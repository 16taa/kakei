import React from 'react';

interface ToastProps {
  message: string;
  onUndo?: (() => void) | null;
}

export const Toast: React.FC<ToastProps> = ({ message, onUndo }) => {
  return (
    <div className="toast-wrap" role="status" aria-live="polite">
      <div className="toast-pill">
        <span>{message}</span>
        {onUndo && (
          <button
            type="button"
            onClick={onUndo}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--background)',
              textDecoration: 'underline',
              fontWeight: 700,
              fontSize: 12,
              padding: 0
            }}
          >
            元に戻す
          </button>
        )}
      </div>
    </div>
  );
};
