import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

// Exclusive creation also protects existing files and symlinks on concurrent setup.
for (const app of ["api", "web"]) {
  const target = "apps/" + app + "/.env";
  const template = readFileSync(target + ".example", "utf8");
  const content =
    app === "api"
      ? template.replace(
          /^MASTER_KEY=.*$/m,
          'MASTER_KEY="' + randomBytes(32).toString("base64") + '"',
        )
      : template;
  try {
    writeFileSync(target, content, { flag: "wx", mode: 0o600 });
    console.log("Created", target);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    console.log("Preserved", target);
  }
}
