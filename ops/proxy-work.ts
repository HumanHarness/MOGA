/** The device's preview choices never become part of a composition. */
export type ProxyFormat = 'h264' | 'prores' | 'dnxhr';
export type ProxySize = 540 | 720 | 1080;
export type ProxySpec = { size: ProxySize; format: ProxyFormat };
export type ProxySettings = { mode: 'auto' | 'original' | 'proxy'; size: 'auto' | ProxySize; format: ProxyFormat };
export type ProxyDemand = {
  window: string;
  busy: boolean;
  playing: boolean;
  late: boolean;
  clips: { src: string; at: number; missing?: boolean }[];
  width?: number;
  height?: number;
  fps?: number;
  decodeLateRate?: number;
  sampleSeconds?: number;
};
export type ProxyControl = {
  signal: AbortSignal;
  beforeEncode: () => Promise<void>;
  progress: (stage: 'probing' | 'encoding' | 'validating', done?: number, total?: number) => void;
  software: <A>(run: () => Promise<A>) => Promise<A>;
};
export type ProxyWork = ProxySpec & {
  dir: string;
  src: string;
  key: string;
  manual: boolean;
  run: (control: ProxyControl) => Promise<unknown>;
};
