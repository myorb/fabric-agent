import { defineConfig } from "vitepress";

const repo = "https://github.com/myorb/fabric-agent";

export default defineConfig({
  title: "fabric-agent",
  description: "AI-native SDK for fabric.js: let LLM agents read and edit canvases reliably.",
  base: "/fabric-agent/",
  cleanUrls: true,
  lastUpdated: true,
  head: [["meta", { name: "theme-color", content: "#2563eb" }]],
  themeConfig: {
    nav: [
      { text: "Guide", link: "/guide/introduction", activeMatch: "/guide/" },
      { text: "Reference", link: "/reference/elements", activeMatch: "/reference/" },
      { text: "llms.txt", link: "/fabric-agent/llms.txt", target: "_blank" },
    ],
    sidebar: {
      "/guide/": [
        {
          text: "Start",
          items: [
            { text: "Introduction", link: "/guide/introduction" },
            { text: "Getting started", link: "/guide/getting-started" },
            { text: "The design model", link: "/guide/design-model" },
          ],
        },
        {
          text: "Guides",
          items: [
            { text: "Agent tools", link: "/guide/agent-tools" },
            { text: "Building an agent", link: "/guide/building-an-agent" },
            { text: "Editing a live canvas", link: "/guide/live-canvas" },
            { text: "Converting fabric JSON", link: "/guide/converting" },
            { text: "Edit operations", link: "/guide/operations" },
            { text: "Design checks", link: "/guide/checks" },
            { text: "Rendering", link: "/guide/rendering" },
            { text: "Existing editors", link: "/guide/existing-editors" },
            { text: "Known limitations", link: "/guide/limitations" },
          ],
        },
      ],
      "/reference/": [
        {
          text: "Reference",
          items: [
            { text: "Elements", link: "/reference/elements" },
            { text: "Operations", link: "/reference/operations" },
            { text: "Tools", link: "/reference/tools" },
            { text: "Issue codes", link: "/reference/issues" },
            { text: "API", link: "/reference/api" },
          ],
        },
      ],
    },
    socialLinks: [{ icon: "github", link: repo }],
    editLink: { pattern: `${repo}/edit/main/docs/:path`, text: "Edit this page on GitHub" },
    search: { provider: "local" },
    footer: { message: "Released under the MIT License." },
    outline: { level: [2, 3] },
  },
});
