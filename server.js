// Render Entrypoint Wrapper
// Enables 'node server.js' to run 'api/server.ts' seamlessly on Render
require("ts-node/register");
require("./api/server.ts");
