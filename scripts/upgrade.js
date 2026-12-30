const { spawnSync } = require("node:child_process");
const { readdirSync } = require("node:fs");
for (const file of readdirSync("prisma/upgrades")
  .filter((f) => /^\d+_\w+\.sql$/.test(f))
  .sort()) {
  const run = spawnSync(
    "npx",
    [
      "prisma",
      "db",
      "execute",
      "--schema",
      "prisma/schema.prisma",
      "--file",
      "prisma/upgrades/" + file,
    ],
    { stdio: "inherit", shell: process.platform === "win32" },
  );
  if (run.status !== 0) process.exit(1);
}
