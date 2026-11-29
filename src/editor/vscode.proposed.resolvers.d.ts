// The `resolvers` proposed API is not in @types/vscode. Only what we use; enabled via argv.json `enable-proposed-api`.
import 'vscode';

declare module 'vscode' {
  export class ResolvedAuthority {
    readonly host: string;
    readonly port: number;
    readonly connectionToken: string | undefined;
    constructor(host: string, port: number, connectionToken?: string);
  }
  export interface RemoteAuthorityResolver {
    resolve(authority: string, context: unknown): ResolvedAuthority | Thenable<ResolvedAuthority>;
  }
  export namespace workspace {
    export function registerRemoteAuthorityResolver(
      authorityPrefix: string,
      resolver: RemoteAuthorityResolver,
    ): Disposable;
  }
}
