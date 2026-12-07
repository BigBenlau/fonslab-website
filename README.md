## Atlas Finance AI

The Atlas Next.js app lives in [atlas-site/](atlas-site/). To preview the company website, download catalog and data dictionary, start here with Node.js 22.13 or later.

```sh
cd atlas-site
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Edit [atlas-site/app/page.tsx](atlas-site/app/page.tsx) to update the homepage. For a Vercel preview, select `atlas-site` as the project root.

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
