import { AlertCircle, RefreshCw } from 'lucide-react';
import { BrandMark } from './BrandMark';

interface BootScreenProps {
  error: string | null;
  scanning: boolean;
  onRetry: () => void;
}

export function BootScreen({ error, scanning, onRetry }: BootScreenProps) {
  const showError = error !== null && !scanning;
  return (
    <div className="boot-screen">
      <div className="boot-inner">
        <div className={`boot-mark ${scanning ? 'is-breathing' : ''}`}>
          <BrandMark size={92} />
        </div>
        <h1 className="boot-title">UniLaunch</h1>
        {showError ? (
          <div className="boot-error" role="alert">
            <AlertCircle size={20} aria-hidden="true" />
            <p>{error}</p>
            <button type="button" className="btn btn-primary" onClick={onRetry}>
              <RefreshCw size={15} aria-hidden="true" />
              重试扫描
            </button>
          </div>
        ) : (
          <>
            <p className="boot-status" role="status">
              <span className="boot-spinner" aria-hidden="true" />
              正在整理你的应用…
            </p>
            <p className="boot-hint">首次扫描会为每个应用生成图标缓存，通常只需几秒</p>
          </>
        )}
      </div>
    </div>
  );
}
