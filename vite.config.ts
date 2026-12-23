import { VitePWA } from "vite-plugin-pwa";
export default {
  base: "./",
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Flash Stories",
        short_name: "Flash Stories",
        theme_color: "#111214",
        background_color: "#111214",
        icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml" }],
      },
      workbox: {
        globPatterns: ["**/*.{html,js,css,jpg,svg,webmanifest,mp3,json}"],
      },
    }),
  ],
};
