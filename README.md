# PhoneFarm

Run the app and its API locally with Node.js 22 or later:

```sh
npm install
npm run dev
```

Open http://localhost:3000. The API and frontend are served together.

## GitHub Pages

After merging the Pages workflow, select **GitHub Actions** as the Pages source in repository settings and run the workflow. Pages serves only the interface, not the PhoneFarm server. To use devices, scraping, and live analytics, run the server separately and enter its base URL in **Bridge**.

For cross-origin access, start the server with `PHONEFARM_ALLOWED_ORIGIN` set to the exact origin of the frontend, for example:

```sh
PHONEFARM_ALLOWED_ORIGIN=https://domaintechhub.github.io npm run dev
```

Only allow an origin you trust: anyone using that frontend can control the server's devices and API. A remotely hosted backend should use HTTPS and appropriate network access controls; the server does not provide authentication.
