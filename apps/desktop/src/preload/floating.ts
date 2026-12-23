// The floating view's sandboxed preload: the typed IPC bridge, narrowed to its own procedures
// (specs/floating-view.feature.md). No raw ipcRenderer and nothing else.
import { exposeFloatingBridge } from '@app/ipc-contract/preload';

exposeFloatingBridge();
