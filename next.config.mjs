import { withSerwist } from "@serwist/turbopack";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "1";

/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  async rewrites() {
    return [
      {
        source: "/api-proxy/:path*",
        destination: "https://api1.panel.good-idea.com.mx/api/:path*",
        //  destination: "https://localhost:7036/api/:path*",
      },
    ];
  },
};

export default withSerwist(nextConfig);