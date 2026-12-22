/*
 * UniLaunch — macOS 四指手势原始触控桥接
 *
 * 通过 dlopen/dlsym 使用系统私有 MultitouchSupport.framework。
 * 只读取归一化触点坐标与手指状态，不修改系统设置，也不拦截/消费系统手势事件。
 *
 * MTTouch 兼容布局与调用约定参考以下 MIT 许可项目（详见 THIRD_PARTY_NOTICES.md）：
 *   - Vatsal057/Glide  (GlideMultitouchBridge.c / GlideMultitouchBridge.h)
 *   - Kyome22/OpenMultitouchSupport (OpenMTTouch.h)
 *
 * 仅编译进 macOS 目标；其他平台不会引用本文件。
 */

#include <ApplicationServices/ApplicationServices.h>
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOKitLib.h>
#include <dlfcn.h>
#include <math.h>
#include <pthread.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#define UL_MAX_DEVICES 8
#define UL_MAX_TOUCHES 32

typedef void *MTDeviceRef;

typedef struct {
    float x;
    float y;
} MTPoint;

typedef struct {
    MTPoint position;
    MTPoint velocity;
} MTVector;

/* 与 macOS 私有 MultitouchSupport.framework 的 MTTouch 内存布局保持兼容。 */
typedef struct {
    int32_t frame;
    int32_t padding;
    double timestamp;
    int32_t identifier;
    int32_t state;
    int32_t finger_id;
    int32_t hand_id;
    MTVector normalized;
    float size;
    int32_t zero1;
    float angle;
    float major_axis;
    float minor_axis;
    MTVector millimeters;
    int32_t zero2[2];
    float unknown;
} MTTouch;

typedef int (*MTContactCallback)(MTDeviceRef, MTTouch *, int32_t, double, int32_t);
typedef MTDeviceRef (*MTDeviceCreateDefaultFunction)(void);
typedef CFMutableArrayRef (*MTDeviceCreateListFunction)(void);
typedef void (*MTRegisterContactFrameCallbackFunction)(MTDeviceRef, MTContactCallback);
typedef void (*MTUnregisterContactFrameCallbackFunction)(MTDeviceRef, MTContactCallback);
typedef void (*MTDeviceStartFunction)(MTDeviceRef, int32_t);
typedef void (*MTDeviceStopFunction)(MTDeviceRef);
typedef void (*MTDeviceReleaseFunction)(MTDeviceRef);
typedef bool (*MTDeviceIsRunningFunction)(MTDeviceRef);

typedef struct {
    float x;
    float y;
} ULGestureTouch;

typedef void (*ULGestureFrameCallback)(
    void *context,
    uint64_t device_id,
    double timestamp,
    const ULGestureTouch *touches,
    int32_t count);

enum {
    UL_OK = 0,
    UL_ERR_INVALID_CALLBACK = 1,
    UL_ERR_FRAMEWORK_UNAVAILABLE = 2,
    UL_ERR_SYMBOLS_UNAVAILABLE = 3,
    UL_ERR_NO_DEVICE = 4,
    UL_ERR_START_FAILED = 5
};

static const char *kFrameworkPath =
    "/System/Library/PrivateFrameworks/MultitouchSupport.framework/MultitouchSupport";

/* g_api_lock 串行化 start/stop/running 等控制操作；g_state_lock 只保护共享状态，回调线程也只用它。 */
static pthread_mutex_t g_api_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_mutex_t g_state_lock = PTHREAD_MUTEX_INITIALIZER;

static void *g_framework = NULL;
static MTDeviceCreateDefaultFunction g_create_default = NULL;
static MTDeviceCreateListFunction g_create_list = NULL;
static MTRegisterContactFrameCallbackFunction g_register_callback = NULL;
static MTUnregisterContactFrameCallbackFunction g_unregister_callback = NULL;
static MTDeviceStartFunction g_start_device = NULL;
static MTDeviceStopFunction g_stop_device = NULL;
static MTDeviceReleaseFunction g_device_release = NULL;
static MTDeviceIsRunningFunction g_is_running = NULL;

static MTDeviceRef g_devices[UL_MAX_DEVICES];
static bool g_device_from_list[UL_MAX_DEVICES];
static int g_device_count = 0;
static bool g_started = false;
static ULGestureFrameCallback g_callback = NULL;
static void *g_context = NULL;
static int32_t g_last_active_count = 0;

/* 调用方必须持有 g_api_lock。 */
static int32_t ensure_framework_locked(void) {
    if (g_framework == NULL) {
        g_framework = dlopen(kFrameworkPath, RTLD_LAZY | RTLD_LOCAL);
        if (g_framework == NULL) {
            return UL_ERR_FRAMEWORK_UNAVAILABLE;
        }
    }
    if (g_register_callback != NULL) {
        return UL_OK;
    }

    g_create_default = (MTDeviceCreateDefaultFunction)dlsym(g_framework, "MTDeviceCreateDefault");
    g_create_list = (MTDeviceCreateListFunction)dlsym(g_framework, "MTDeviceCreateList");
    g_register_callback =
        (MTRegisterContactFrameCallbackFunction)dlsym(g_framework, "MTRegisterContactFrameCallback");
    g_start_device = (MTDeviceStartFunction)dlsym(g_framework, "MTDeviceStart");
    g_stop_device = (MTDeviceStopFunction)dlsym(g_framework, "MTDeviceStop");

    bool required_ok = g_register_callback != NULL && g_start_device != NULL && g_stop_device != NULL &&
                       (g_create_list != NULL || g_create_default != NULL);
    if (!required_ok) {
        g_create_default = NULL;
        g_create_list = NULL;
        g_register_callback = NULL;
        g_start_device = NULL;
        g_stop_device = NULL;
        return UL_ERR_SYMBOLS_UNAVAILABLE;
    }

    g_unregister_callback = (MTUnregisterContactFrameCallbackFunction)dlsym(
        g_framework, "MTUnregisterContactFrameCallback");
    g_device_release = (MTDeviceReleaseFunction)dlsym(g_framework, "MTDeviceRelease");
    g_is_running = (MTDeviceIsRunningFunction)dlsym(g_framework, "MTDeviceIsRunning");
    return UL_OK;
}

static int contact_frame_callback(
    MTDeviceRef device,
    MTTouch *touches,
    int32_t count,
    double timestamp,
    int32_t frame) {
    (void)frame;
    if (count < 0 || count > UL_MAX_TOUCHES || (count > 0 && touches == NULL)) {
        return 0;
    }

    ULGestureTouch active[UL_MAX_TOUCHES];
    int32_t active_count = 0;
    for (int32_t index = 0; index < count; index++) {
        int32_t state = touches[index].state;
        /* 3 = making（刚落下），4 = touching（持续接触）；悬浮/抬起/离开都不计。 */
        if (state != 3 && state != 4) {
            continue;
        }
        float x = touches[index].normalized.position.x;
        float y = touches[index].normalized.position.y;
        if (!isfinite(x) || !isfinite(y)) {
            continue;
        }
        active[active_count].x = x;
        active[active_count].y = y;
        active_count++;
    }

    ULGestureFrameCallback callback = NULL;
    void *context = NULL;
    bool should_forward = false;

    pthread_mutex_lock(&g_state_lock);
    if (g_started && g_callback != NULL) {
        /* 手指全部抬起后的第一帧空数据也要送达 Rust，用于复位手势状态机。 */
        should_forward = active_count > 0 || g_last_active_count > 0;
        g_last_active_count = active_count;
        callback = g_callback;
        context = g_context;
    }
    pthread_mutex_unlock(&g_state_lock);

    if (should_forward && callback != NULL) {
        callback(
            context,
            (uint64_t)(uintptr_t)device,
            timestamp,
            active,
            active_count);
    }
    return 0;
}

static void release_device(MTDeviceRef device, bool from_list) {
    if (device == NULL) {
        return;
    }
    if (!from_list && g_device_release != NULL) {
        g_device_release(device);
    } else {
        CFRelease(device);
    }
}

int32_t ul_gesture_available(void) {
    pthread_mutex_lock(&g_api_lock);
    int32_t status = ensure_framework_locked();
    pthread_mutex_unlock(&g_api_lock);
    return status == UL_OK ? 1 : 0;
}

int32_t ul_gesture_start(ULGestureFrameCallback callback, void *context) {
    if (callback == NULL) {
        return UL_ERR_INVALID_CALLBACK;
    }

    pthread_mutex_lock(&g_api_lock);

    pthread_mutex_lock(&g_state_lock);
    if (g_started) {
        g_callback = callback;
        g_context = context;
        g_last_active_count = 0;
        pthread_mutex_unlock(&g_state_lock);
        pthread_mutex_unlock(&g_api_lock);
        return UL_OK;
    }
    pthread_mutex_unlock(&g_state_lock);

    int32_t status = ensure_framework_locked();
    if (status != UL_OK) {
        pthread_mutex_unlock(&g_api_lock);
        return status;
    }

    MTDeviceRef devices[UL_MAX_DEVICES];
    bool from_list[UL_MAX_DEVICES];
    memset(devices, 0, sizeof(devices));
    memset(from_list, 0, sizeof(from_list));
    int device_count = 0;

    if (g_create_list != NULL) {
        CFMutableArrayRef list = g_create_list();
        if (list != NULL) {
            CFIndex total = CFArrayGetCount(list);
            for (CFIndex index = 0; index < total && device_count < UL_MAX_DEVICES; index++) {
                MTDeviceRef device = (MTDeviceRef)CFArrayGetValueAtIndex(list, index);
                if (device == NULL) {
                    continue;
                }
                bool duplicate = false;
                for (int seen = 0; seen < device_count; seen++) {
                    if (devices[seen] == device) {
                        duplicate = true;
                        break;
                    }
                }
                if (duplicate) {
                    continue;
                }
                CFRetain(device);
                devices[device_count] = device;
                from_list[device_count] = true;
                device_count++;
            }
            CFRelease(list);
        }
    }
    if (device_count == 0 && g_create_default != NULL) {
        MTDeviceRef device = g_create_default();
        if (device != NULL) {
            devices[0] = device;
            from_list[0] = false;
            device_count = 1;
        }
    }
    if (device_count == 0) {
        pthread_mutex_unlock(&g_api_lock);
        return UL_ERR_NO_DEVICE;
    }

    pthread_mutex_lock(&g_state_lock);
    g_callback = callback;
    g_context = context;
    g_last_active_count = 0;
    for (int index = 0; index < UL_MAX_DEVICES; index++) {
        g_devices[index] = index < device_count ? devices[index] : NULL;
        g_device_from_list[index] = index < device_count ? from_list[index] : false;
    }
    g_device_count = device_count;
    g_started = true;
    pthread_mutex_unlock(&g_state_lock);

    for (int index = 0; index < device_count; index++) {
        g_register_callback(devices[index], contact_frame_callback);
        g_start_device(devices[index], 0);
    }

    pthread_mutex_unlock(&g_api_lock);
    return UL_OK;
}

void ul_gesture_stop(void) {
    pthread_mutex_lock(&g_api_lock);

    pthread_mutex_lock(&g_state_lock);
    MTDeviceRef devices[UL_MAX_DEVICES];
    bool from_list[UL_MAX_DEVICES];
    int device_count = g_device_count;
    memcpy(devices, g_devices, sizeof(devices));
    memcpy(from_list, g_device_from_list, sizeof(from_list));
    g_started = false;
    g_callback = NULL;
    g_context = NULL;
    g_last_active_count = 0;
    g_device_count = 0;
    for (int index = 0; index < UL_MAX_DEVICES; index++) {
        g_devices[index] = NULL;
        g_device_from_list[index] = false;
    }
    pthread_mutex_unlock(&g_state_lock);

    for (int index = 0; index < device_count; index++) {
        MTDeviceRef device = devices[index];
        if (device == NULL) {
            continue;
        }
        if (g_unregister_callback != NULL) {
            g_unregister_callback(device, contact_frame_callback);
        }
        if (g_stop_device != NULL) {
            g_stop_device(device);
        }
        release_device(device, from_list[index]);
    }

    pthread_mutex_unlock(&g_api_lock);
}

int32_t ul_gesture_running(void) {
    pthread_mutex_lock(&g_api_lock);
    pthread_mutex_lock(&g_state_lock);
    bool started = g_started;
    int device_count = g_device_count;
    MTDeviceRef devices[UL_MAX_DEVICES];
    memcpy(devices, g_devices, sizeof(devices));
    MTDeviceIsRunningFunction is_running = g_is_running;
    pthread_mutex_unlock(&g_state_lock);

    int32_t running = 0;
    if (started && device_count > 0) {
        if (is_running == NULL) {
            running = 1;
        } else {
            for (int index = 0; index < device_count; index++) {
                if (devices[index] != NULL && is_running(devices[index])) {
                    running = 1;
                    break;
                }
            }
        }
    }
    pthread_mutex_unlock(&g_api_lock);
    return running;
}

int32_t ul_gesture_device_count(void) {
    pthread_mutex_lock(&g_state_lock);
    int32_t count = g_started ? g_device_count : 0;
    pthread_mutex_unlock(&g_state_lock);
    return count;
}

int32_t ul_gesture_permission_status(void) {
    return AXIsProcessTrusted() ? 1 : 0;
}

int32_t ul_gesture_request_permission(void) {
    const void *keys[] = {(const void *)kAXTrustedCheckOptionPrompt};
    const void *values[] = {(const void *)kCFBooleanTrue};
    CFDictionaryRef options = CFDictionaryCreate(
        kCFAllocatorDefault,
        keys,
        values,
        1,
        &kCFTypeDictionaryKeyCallBacks,
        &kCFTypeDictionaryValueCallBacks);
    if (options == NULL) {
        return AXIsProcessTrusted() ? 1 : 0;
    }
    Boolean trusted = AXIsProcessTrustedWithOptions(options);
    CFRelease(options);
    return trusted ? 1 : 0;
}

/*
 * 通过私有 NXOpenEventStatus / IOConnectSetCFProperties 立即更新内核事件状态驱动中的
 * 系统手势开关（仅由用户在 UniLaunch 设置中明确点击「接管/恢复」时调用）。
 * 参考 MIT 许可项目 Vatsal057/Glide (GlideMultitouchBridge.c) 的做法。
 */
typedef io_connect_t (*NXOpenEventStatusFn)(void);
typedef void (*NXCloseEventStatusFn)(io_connect_t);

static io_connect_t g_evs_handle = 0;
static pthread_mutex_t g_evs_lock = PTHREAD_MUTEX_INITIALIZER;

static void *resolve_nx_symbol(const char *name) {
    void *symbol = dlsym(RTLD_DEFAULT, name);
    if (symbol != NULL) {
        return symbol;
    }
    static void *core_graphics = NULL;
    if (core_graphics == NULL) {
        core_graphics = dlopen(
            "/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics",
            RTLD_LAZY | RTLD_LOCAL);
    }
    return core_graphics != NULL ? dlsym(core_graphics, name) : NULL;
}

static io_connect_t get_event_status_handle(void) {
    pthread_mutex_lock(&g_evs_lock);
    if (g_evs_handle == 0) {
        NXOpenEventStatusFn open_fn = (NXOpenEventStatusFn)resolve_nx_symbol("NXOpenEventStatus");
        if (open_fn != NULL) {
            g_evs_handle = open_fn();
        }
    }
    io_connect_t handle = g_evs_handle;
    pthread_mutex_unlock(&g_evs_lock);
    return handle;
}

int32_t ul_gesture_set_system_property(const char *key, int32_t value) {
    if (key == NULL) {
        return 0;
    }
    CFStringRef cf_key =
        CFStringCreateWithCString(kCFAllocatorDefault, key, kCFStringEncodingUTF8);
    if (cf_key == NULL) {
        return 0;
    }
    CFNumberRef cf_value = CFNumberCreate(kCFAllocatorDefault, kCFNumberIntType, &value);
    if (cf_value == NULL) {
        CFRelease(cf_key);
        return 0;
    }
    CFMutableDictionaryRef dict = CFDictionaryCreateMutable(
        kCFAllocatorDefault,
        1,
        &kCFTypeDictionaryKeyCallBacks,
        &kCFTypeDictionaryValueCallBacks);
    if (dict == NULL) {
        CFRelease(cf_value);
        CFRelease(cf_key);
        return 0;
    }
    CFDictionarySetValue(dict, cf_key, cf_value);

    bool ok = false;
    io_connect_t handle = get_event_status_handle();
    kern_return_t kr = handle != 0 ? IOConnectSetCFProperties(handle, dict) : KERN_FAILURE;
    if (handle != 0 && kr != KERN_SUCCESS) {
        // 连接可能已失效：关闭重建后重试一次。
        pthread_mutex_lock(&g_evs_lock);
        NXCloseEventStatusFn close_fn = (NXCloseEventStatusFn)resolve_nx_symbol("NXCloseEventStatus");
        if (close_fn != NULL && g_evs_handle != 0) {
            close_fn(g_evs_handle);
        }
        NXOpenEventStatusFn open_fn = (NXOpenEventStatusFn)resolve_nx_symbol("NXOpenEventStatus");
        g_evs_handle = open_fn != NULL ? open_fn() : 0;
        handle = g_evs_handle;
        pthread_mutex_unlock(&g_evs_lock);
        if (handle != 0) {
            kr = IOConnectSetCFProperties(handle, dict);
        }
    }
    ok = handle != 0 && kr == KERN_SUCCESS;

    CFRelease(dict);
    CFRelease(cf_value);
    CFRelease(cf_key);
    return ok ? 1 : 0;
}
