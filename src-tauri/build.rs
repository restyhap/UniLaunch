fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        // 仅 macOS 目标编译私有 MultitouchSupport 桥接；其他平台不引用该文件。
        println!("cargo:rerun-if-changed=src/gesture/macos/bridge.c");
        cc::Build::new()
            .file("src/gesture/macos/bridge.c")
            .warnings(true)
            .compile("unilaunch_gesture_bridge");
        println!("cargo:rustc-link-lib=framework=ApplicationServices");
        println!("cargo:rustc-link-lib=framework=CoreFoundation");
        println!("cargo:rustc-link-lib=framework=IOKit");
    }
    tauri_build::build();
}
