/** Pinned toolchain versions used by the Dockerfile generator. Bump deliberately. */
export const VERSIONS = {
  node: '22.12.0',
  go: '1.23.4',
  rust: '1.83.0',
  temurin: '21',
  dotnetChannel: '8.0',
  codeServer: '4.96.4',
} as const;
