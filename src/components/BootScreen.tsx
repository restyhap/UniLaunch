import { AlertCircle, RefreshCw } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { useI18n } from '../lib/i18n';

interface BootScreenProps {
  error: string | null;
  scanning: boolean;
  onRetry: () => void;
}

export function BootScreen({ error, scanning, onRetry }: BootScreenProps) {
  const { t } = useI18n();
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
              {t('boot.retry')}
            </button>
          </div>
        ) : (
          <>
            <p className="boot-status" role="status">
              <span className="boot-spinner" aria-hidden="true" />
              {t('boot.scanning')}
            </p>
            <p className="boot-hint">{t('boot.hint')}</p>
          </>
        )}
      </div>
    </div>
  );
}
