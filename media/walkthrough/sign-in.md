# Sign in to your AI tool inside the sandbox

Sign in from the sandbox window or terminal — for example run `claude`, `codex` or `gemini` in the sandbox
terminal and follow the login prompt.

Logins are stored in the sandbox's own home volume (`ai-sandbox-<name>-home`). They survive rebuilds, are never
copied to your host, and are deleted only if you choose **Delete + home volume**.

> The status bar shows **$(shield) Sandbox: &lt;name&gt;** when a window runs inside a sandbox, and warns
> **AI not sandboxed** when AI extensions are active on your host.
