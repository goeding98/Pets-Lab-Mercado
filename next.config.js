/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: { allowedOrigins: ["localhost:3000"] },
    // Plantilla del Excel de pipeline (/pipeline/excel la llena con los datos)
    outputFileTracingIncludes: { "/pipeline/excel": ["./lib/templates/**"] },
  },
}

module.exports = nextConfig
