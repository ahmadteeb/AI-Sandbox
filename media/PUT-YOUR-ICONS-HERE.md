# Your icons go in this folder

Put these files here **before** you start Claude Code. It won't overwrite files that already exist. If a file is
missing, it creates a placeholder that you can replace later.

| File | Used for | Format |
|---|---|---|
| `icon.png` | Marketplace / Open VSX listing and the Extensions view | PNG, **256×256** (minimum 128×128), square. SVG is **not** allowed here |
| `activitybar.svg` | The AI Sandbox button in the left activity bar | SVG, 24×24 viewBox, **single color** using `fill="currentColor"` (VS Code tints it with the theme) |

Tips:
- Activity-bar icons must be simple outlines or silhouettes; colors and gradients are ignored.
- If you only have a PNG logo, use it as `icon.png` and ask Claude Code to draw a simple monochrome `activitybar.svg`
  based on it (the placeholder step does this automatically).
- To swap icons later, replace the file(s) and run `npm run package` again.
