# Deploy FailureForge

Use the public Vercel deployment for a judge or visitor. It includes recorded experiments and synchronized camera footage. Use the private deployment for a team that needs to upload a prototype, change operating conditions, save projects and run new simulations.

## Publish the recorded demo

1. Push the deployment files to the Git branch you want Vercel to build. In the Vercel dashboard choose **Add New → Project** and import **PerynnNeo/FailureForge**.
2. Use the repository root (`.`), select **Other** for the framework and choose Node.js **22.x**. Leave the install, build and output settings at their repository defaults. The public demo needs no environment variables.
3. Choose **Deploy**. Open the generated URL, select **Watch the bowl replay**, then **Play matched recordings**. Switch from **Main** to **Wrist** while comparing the runs. The reference places the bowl in 89 steps. The same starting state reaches the 280-step timeout with the camera shifted 7.74 mm.
4. Open `/demo.html` on the deployment for direct links to the packaging lift, thermal enclosure, NIST physical trial and scenario reviews. For a judge-facing URL, open it in a signed-out browser and confirm your Vercel access settings allow visitors to watch.

You can also deploy from this checkout with the Vercel CLI. Run `npx vercel` from the repository root for a preview. When you are ready to publish the production URL, run `npx vercel --prod`. [Vercel Git deployments](https://vercel.com/docs/deployments/deploying-from-git) · [Vercel CLI deployments](https://vercel.com/docs/cli/deploying-from-cli)

### Build locally

From the repository root with Node.js 22 and Python 3.11 or later, run the following commands. The second command produces `.vercel/output` using the same build script as the hosted project.

```sh
npm ci --prefix apps/web --include=dev
python deploy/build_vercel.py
```

The build checks the recorded evidence against its hashes. It writes the web app, selected API responses, supporting measurements, videos and original case ZIP to the static output. The study guide links the recording credits, including the terms for the scanned dishes and HOPE prop visible in the bowl scene. Vercel routes the app’s read requests to those files. Video players can seek with HTTP byte ranges. Playback works with the laptop switched off. The public build accepts no writes. [Vercel Build Output API](https://vercel.com/docs/build-output-api)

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
