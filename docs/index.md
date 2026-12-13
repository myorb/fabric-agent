---
layout: home

hero:
  name: fabric-agent
  text: Let AI agents edit fabric.js canvases
  tagline: A compact design model, validated edit operations, layout checks and ready-made LLM tools, so models never have to write fabric JSON.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Why fabric-agent?
      link: /guide/introduction
    - theme: alt
      text: GitHub
      link: https://github.com/myorb/fabric-agent

features:
  - title: Made for models
    details: Stable ids, top-left boxes rotated about the center, CSS colors. About 6× fewer tokens than fabric JSON, and nothing hidden like origins or path offsets.
  - title: Exact conversion
    details: Converts to and from fabric JSON with no fabric import. Placement is tested against real fabric 7 for every element kind; objects it doesn't model are kept as they are.
  - title: Edits that explain themselves
    details: Nine all-or-nothing operations. Errors name the failing step and list what's allowed; common borrowed names like fill or textAlign are mapped to the right property.
  - title: Feedback built in
    details: After each edit the model hears about clipped text, overlaps, small type and low contrast, measured against whatever is behind the text.
  - title: Any provider
    details: Tool definitions and result shapes for the Anthropic Messages API, OpenAI Chat Completions and Responses, and MCP.
  - title: Live canvas binding
    details: Apply edits to the canvas the user is looking at. Only changed objects are replaced, and edits the user makes between tool calls are kept.
---
