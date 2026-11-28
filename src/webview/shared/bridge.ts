// Typed bridge to the extension host + persisted webview state.
interface VsCodeApi<S> {
  postMessage(m: unknown): void;
  getState(): S | undefined;
  setState(s: S): void;
}
declare function acquireVsCodeApi<S>(): VsCodeApi<S>;

export function bridge<In extends { type: string }, Out, S>() {
  const api = acquireVsCodeApi<S>();
  const handlers = new Map<string, ((m: never) => void)[]>();
  window.addEventListener('message', (e: MessageEvent<In>) => {
    for (const h of handlers.get(e.data?.type) ?? []) h(e.data as never);
  });
  return {
    post: (m: Out) => api.postMessage(m),
    on<T extends In['type']>(type: T, h: (m: Extract<In, { type: T }>) => void) {
      handlers.set(type, [...(handlers.get(type) ?? []), h as (m: never) => void]);
    },
    getState: () => api.getState(),
    setState: (s: S) => api.setState(s),
  };
}
