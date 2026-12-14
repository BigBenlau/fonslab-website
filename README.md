## Atlas Finance AI

### Deploy Atlas on Vercel

Import `BigBenlau/fonslab-website` and select **`atlas-site`** as the Vercel project's **Root Directory**. The repository root contains the FonsLab app. Use `main` for production and leave Output Directory on automatic. [vercel.json](atlas-site/vercel.json) selects Next.js, `npm ci` and `npm run build`.

The site ships with an empty catalog. Ethereum files use UTC days, HyperCore event files use UTC hours, and ABCI State snapshots use block numbers with verified UTC block times. Publish data on the separate archive server. For an external data archive, see [Vercel setup and page locations](atlas-site/README.md#vercel).

### Local preview

Use Node.js 22.13 or later.

```sh
cd atlas-site
npm ci
npm run dev
```

Preview the default [English site](http://localhost:3000/) or [Traditional Chinese](http://localhost:3000/zh/). Both languages share [page content](atlas-site/lib/copy.json) and [dataset definitions](atlas-site/lib/datasets.json). Update both translations together. Run `npm test` to exercise catalog filters and the archive publisher. The build checks translation pairs and internal links across all 26 English and Traditional Chinese pages, including 16 dataset detail pages.

### Self-hosted HTTP

On a prepared Ubuntu server, run these commands from the repository root. Run the last command on first installation and when switching the existing Nginx site to HTTP.

```sh
git pull --ff-only && npm --prefix atlas-site run deploy
sudo python3 atlas-site/nginx/install.py
```

Visit `http://SERVER_IP:10443/`. The [Atlas project guide](atlas-site/README.md) covers first-time setup and publishing historical data from server storage.

## FonsLab website

This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

Run the development server from the repository root:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `src/app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
