# Install Docker

AI Sandbox runs every sandbox as a locked-down Docker container.

| OS | What to install |
|---|---|
| **Linux** | [Docker Engine](https://docs.docker.com/engine/install/). Add yourself to the `docker` group: `sudo usermod -aG docker $USER`, then log out and in. |
| **macOS** | [Docker Desktop](https://docs.docker.com/desktop/setup/install/mac-install/) (Colima and OrbStack also work). |
| **Windows** | [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/). |

Start Docker, then press **Check Docker** — the step completes when the daemon answers.
