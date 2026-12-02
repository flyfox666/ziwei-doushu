/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['lunar-javascript'],
  outputFileTracingExcludes: { '/*': ['./data/**/*', './.npm-cache/**/*'] },
  turbopack: { root: __dirname },
};

module.exports = nextConfig;
