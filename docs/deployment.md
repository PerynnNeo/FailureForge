# Deploy FailureForge

The public Vercel deployment includes the full CPU workbench, an instant browser workbench, and the recorded studies. Visitors can upload their own prototypes and run supported simulations. The private Docker deployment is available for a team with its own storage and hardware.

## Publish the Vercel workbench

1. Push the deployment files to the Git branch you want Vercel to build. In the Vercel dashboard choose **Add New → Project** and import **PerynnNeo/FailureForge**.
2. Use the repository root (`.`), select **Other** for the framework and choose Node.js **22.x**. Leave the install, build and output settings at their repository defaults. The public deployment uses the project’s Vercel OIDC identity to start Sandbox compute. The SDK needs Node 22.19 or later. [Sandbox authentication](https://vercel.com/docs/sandbox)
3. Choose **Deploy**. Open `/live/?start=project` on the generated URL and select **Open my workbench**. Create a project, upload the model or measurements, choose a supported analysis, run it and open its evidence. The first launch installs the pinned CPU solver and camera dependencies. Return to `/live/` in the same browser to resume your workspace. Clearing the site cookie removes that browser’s ability to reopen its earlier projects. Export evidence you need to retain.
4. For an instant comparison open `/#/test`. Choose a sample or import a supported reference JSON, change an operating condition and compare the newly calculated results and synchronized 3D views. These projects are stored in the browser. `/demo.html` links the original bowl camera recordings, the lift, thermal and NIST studies. Check the production URL in a signed-out browser to verify visitor access.

You can also deploy from this checkout with the Vercel CLI. Run `npx vercel` from the repository root for a preview. When you are ready to publish the production URL, run `npx vercel --prod`. [Vercel Git deployments](https://vercel.com/docs/deployments/deploying-from-git) · [Vercel CLI deployments](https://vercel.com/docs/cli/deploying-from-cli)

### Build locally

From the repository root with Node.js 22.19 or later and Python 3.11 or later, run the following commands. The second command produces `.vercel/output` using the same build script as the hosted project.

```sh
npm ci --prefix apps/web --include=dev
python deploy/build_vercel.py
```

The build verifies the saved evidence and bundles the full web app, Python solver sources and a Node launch function. The study guide links the recording credits. Saved videos and browser-only tests remain available when hosted CPU compute is paused. [Vercel Build Output API](https://vercel.com/docs/build-output-api)

### Hosted compute and storage

An explicit launch starts or resumes one named Vercel Sandbox for the production project. The function exchanges a short-lived, one-use ticket for a guest session on the workspace origin. Each guest has a separate SQLite database, project files, jobs and camera recordings. Uploads and media go directly to the workspace. Preview deployments use separate sandbox names. The app exports the original evidence bundles through the normal project screens.

The CPU sandbox runs for up to 45 minutes per session and keeps its most recent snapshot for seven days. Reopen `/live/` to resume after it sleeps. Hobby compute has monthly quotas and pauses at its included limit. Fresh LIBERO/SmolVLA inference still needs a qualified GPU host, and open-ended local-model scenario generation needs Ollama. The recorded RTX 5090 experiment plays on the site independently. [Vercel persistence](https://vercel.com/docs/sandbox/concepts/persistent-sandboxes) · [Vercel usage limits](https://vercel.com/docs/sandbox/pricing) · [GPU host qualification](robotics-setup.md)

## Deploy a private workbench

Use a separate Vercel project if you also want the judge demo to stay public. The private deployment serves a single shared engineering workspace. A persistent Linux Docker host runs the application, SQLite database, CPU solvers and camera renderer. The included Caddy gateway handles TLS and browser login. Each authenticated operator can access the whole workspace.

1. Point a DNS hostname such as `workbench.example.com` to the Docker host and allow inbound TCP ports 80 and 443 for Caddy. On that host, copy `deploy/.env.example` to `deploy/.env`.
2. Set `FAILUREFORGE_DOMAIN` to the hostname and `FAILUREFORGE_ORIGINS` to the comma-separated HTTPS origins engineers will use, for example `https://workbench.example.com,https://your-workbench.vercel.app`. Add a preview or custom hostname explicitly if it should accept writes.
3. Set `FAILUREFORGE_BASIC_USER` to the browser login name. Run `docker run --rm -it caddy:2-alpine caddy hash-password` and enter the browser password at its prompt. Paste the bcrypt output inside single quotes in `FAILUREFORGE_BASIC_HASH`. Generate a separate internal token with `python -c "import secrets; print(secrets.token_urlsafe(48))"` and set `FAILUREFORGE_API_TOKEN` to the result. Keep `deploy/.env` on the host. [Caddy browser authentication](https://caddyserver.com/docs/caddyfile/directives/basic_auth)
4. Start the workbench from the repository root on the Docker host.

   ```sh
   docker compose --env-file deploy/.env -f deploy/compose.yaml up -d --build
   docker compose --env-file deploy/.env -f deploy/compose.yaml ps
   ```

5. Open `https://workbench.example.com`, enter the browser login and create a project. For a Vercel URL, set the following two environment variables on the **private Vercel project**, then redeploy it. Vercel forwards the frontend, API and recordings to the same authenticated origin. Browser and API credentials stay on the Docker host. [Vercel external rewrites](https://vercel.com/docs/routing/rewrites)

   | Vercel variable | Example value |
   | --- | --- |
   | `FAILUREFORGE_DEPLOY_MODE` | `private` |
   | `FAILUREFORGE_BACKEND_ORIGIN` | `https://workbench.example.com` |

The `app-data` volume holds projects, uploads, runs and recordings. Keep one application instance on this local disk. `docker compose --env-file deploy/.env -f deploy/compose.yaml down` stops the services and keeps the volumes. For a consistent backup, stop the application and back up the entire data volume. The compose service starts with an empty workspace. Fresh CPU studies and rendering run in the container. Live SmolVLA/LIBERO campaigns need a separately qualified execution host, and model-assisted scenario discovery needs the configured Ollama service. [Execution host setup](robotics-setup.md) · [Scenario discovery setup](../README.md#discover-scenarios-on-cpu)
