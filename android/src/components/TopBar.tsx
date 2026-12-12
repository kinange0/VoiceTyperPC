import {
  AudioLines,
  Monitor,
  Moon,
  Radio,
  Smartphone,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAppDispatch, useAppSelector } from '../store';
import type { AppTab, ConnectionStatus } from '../store/voiceSlice';
import { setTheme } from '../store/voiceSlice';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  connectionStatus: ConnectionStatus;
  wsUrl: string;
  onConnectToggle: () => void;
}

const STATUS_LABEL: Record<ConnectionStatus, string> = {
  connected: 'Connected',
  connecting: 'Connecting',
  disconnected: 'Offline',
  error: 'Error',
};

function statusDotClass(status: ConnectionStatus) {
  if (status === 'connected') return 'bg-good';
  if (status === 'connecting') return 'bg-warn';
  if (status === 'error') return 'bg-bad';
  return 'bg-ink-600';
}

export function TopBar({
  activeTab,
  onSelectTab,
  connectionStatus,
  wsUrl,
  onConnectToggle,
}: TopBarProps) {
  const dispatch = useAppDispatch();
  const theme = useAppSelector((s) => s.voice.theme);
  const isConnected = connectionStatus === 'connected';
  const isConnecting = connectionStatus === 'connecting';

  return (
    <header className="vt-topbar">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-3 sm:gap-4 sm:px-6 lg:px-8">
        <span className="vt-brand-tile" aria-hidden="true">
          <AudioLines className="h-4 w-4" />
        </span>
        <span className="min-w-0 truncate font-display text-[15px] font-semibold tracking-tight text-fg sm:text-base">
          VoiceTyperPC
        </span>

        <nav aria-label="Primary sections" className="ml-3 hidden items-center gap-1 md:flex">
          <TopTab
            label="Bridge Console"
            active={activeTab === 'bridge'}
            onClick={() => onSelectTab('bridge')}
          />
          <TopTab
            label="PC Setup"
            active={activeTab === 'setup'}
            onClick={() => onSelectTab('setup')}
          />
        </nav>

        <div className="ml-auto flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => dispatch(setTheme(theme === 'dark' ? 'light' : 'dark'))}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="vt-btn vt-btn-ghost shrink-0 w-9 h-9"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          <span className="hidden min-w-0 items-center gap-1.5 sm:flex">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass(connectionStatus)}`}
              aria-hidden="true"
            />
            <span className="min-w-[74px] text-[11px] font-semibold uppercase tracking-[0.08em] text-fg-2">
              {STATUS_LABEL[connectionStatus]}
            </span>
            <span className="hidden max-w-[150px] truncate font-mono text-[10.5px] text-fg-3 lg:inline">
              {wsUrl.replace(/^wss?:\/\//, '')}
            </span>
          </span>

          <button
            type="button"
            onClick={onConnectToggle}
            aria-label={isConnected ? 'Disconnect from PC' : 'Connect to PC'}
            className={`vt-btn w-11 px-0 sm:w-auto sm:min-w-[128px] sm:justify-center sm:px-3.5 ${
              isConnected ? 'vt-btn-soft' : 'vt-btn-primary'
            }`}
          >
            {isConnected ? (
              <Wifi className="h-4 w-4" aria-hidden="true" />
            ) : isConnecting ? (
              <Radio className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <WifiOff className="h-4 w-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {isConnected ? 'Disconnect' : isConnecting ? 'Connecting…' : 'Connect PC'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}

function TopTab({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`min-h-11 rounded-lg px-3 text-[12.5px] font-semibold transition-colors cursor-pointer ${
        active
          ? 'bg-white/[0.06] text-fg shadow-[0_1px_0_rgba(255,255,255,0.06)_inset]'
          : 'text-fg-3 hover:bg-white/[0.03] hover:text-fg'
      }`}
    >
      {label}
    </button>
  );
}

interface MobileBottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
}

export function MobileBottomNav({ activeTab, onSelectTab }: MobileBottomNavProps) {
  return (
    <nav aria-label="Mobile navigation" className="vt-dock md:hidden">
      <button
        type="button"
        onClick={() => onSelectTab('bridge')}
        data-active={activeTab === 'bridge'}
        aria-current={activeTab === 'bridge' ? 'page' : undefined}
        className="vt-dock-item"
      >
        <Smartphone className="h-5 w-5" aria-hidden="true" />
        <span>Bridge</span>
      </button>
      <button
        type="button"
        onClick={() => onSelectTab('setup')}
        data-active={activeTab === 'setup'}
        aria-current={activeTab === 'setup' ? 'page' : undefined}
        className="vt-dock-item"
      >
        <Monitor className="h-5 w-5" aria-hidden="true" />
        <span>PC Setup</span>
      </button>
    </nav>
  );
}
