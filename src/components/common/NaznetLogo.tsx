import React from 'react';

interface NaznetLogoProps {
  variant?: 'full' | 'icon-only' | 'white' | 'dark';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showTagline?: boolean;
  className?: string;
}

const NN_ICON_SRC = '/naznet-nn-icon.png';

export const NaznetLogo: React.FC<NaznetLogoProps> = ({
  variant = 'full',
  size = 'md',
  showTagline = true,
  className = '',
}) => {
  const isWhite = variant === 'white';

  const iconSizes = {
    sm: 'w-10 h-10 rounded-[12px]',
    md: 'w-12 h-12 rounded-[14px]',
    lg: 'w-16 h-16 rounded-2xl',
    xl: 'w-44 h-44 rounded-3xl',
  };

  const titleSizes = {
    sm: 'text-base',
    md: 'text-xl',
    lg: 'text-3xl',
    xl: 'text-4xl',
  };

  const subSizes = {
    sm: 'text-[9px]',
    md: 'text-[11px]',
    lg: 'text-xs tracking-wider',
    xl: 'text-sm tracking-widest',
  };

  const primaryPurple = isWhite ? '#FFFFFF' : '#2A1191';
  const accentOrange = '#FF6A00';

  const logoImage = (
    <img
      src={NN_ICON_SRC}
      alt="Naznet"
      draggable={false}
      className={`${iconSizes[size]} object-contain bg-white shrink-0 select-none shadow-xs`}
    />
  );

  if (variant === 'icon-only' || size === 'xl') {
    return (
      <div className={`inline-flex items-center justify-center shrink-0 ${className}`}>
        {logoImage}
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-2.5 select-none ${className}`}>
      {logoImage}
      <div className="flex flex-col justify-center leading-none">
        <div className="flex items-baseline font-black tracking-tight">
          <span className={titleSizes[size]} style={{ color: primaryPurple, fontWeight: 900 }}>
            Naz
          </span>
          <span className={titleSizes[size]} style={{ color: accentOrange, fontWeight: 900 }}>
            net
          </span>
        </div>

        <div className="flex items-center gap-1 mt-0.5">
          <span
            className="h-[2px] w-3 rounded-full"
            style={{ backgroundColor: accentOrange }}
          />
          <span
            className={`font-black uppercase tracking-wider ${subSizes[size]}`}
            style={{ color: isWhite ? '#FFFFFF' : '#2A1191' }}
          >
            Datasub
          </span>
          <span
            className="h-[2px] w-3 rounded-full"
            style={{ backgroundColor: accentOrange }}
          />
        </div>

        {showTagline && (
          <span
            className={`font-semibold mt-0.5 ${
              isWhite ? 'text-purple-200/90' : 'text-slate-500'
            } text-[10px] sm:text-xs`}
          >
            Seamless Connections.
          </span>
        )}
      </div>
    </div>
  );
};
