import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  basePath: "/veles-toolkit",
  images: { unoptimized: true },
  trailingSlash: true,
  env: { NEXT_PUBLIC_BASE_PATH: "/veles-toolkit" },
};

export default nextConfig;
