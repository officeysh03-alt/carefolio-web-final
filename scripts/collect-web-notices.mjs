import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Run on a private source-map export. Only package names and notices are published.
const root = path.resolve(import.meta.dirname, "..");
const maps = process.argv[2];
if (!maps) throw new Error("Provide the web export's JS source-map directory.");
const folders = new Set();
for (const file of await readdir(maps)) {
  if (!file.endsWith(".js.map")) continue;
  const { sources } = JSON.parse(await readFile(path.join(maps, file), "utf8"));
  for (const source of sources) {
    const match = source.match(
      /^\/(node_modules\/.+\/node_modules\/(?:@[^/]+\/)?[^/]+)\//,
    );
    if (match) folders.add(path.resolve(root, match[1]));
  }
}
if (!folders.size) throw new Error("No production package sources found.");

const reactNativeLicense = await readFile(
  path.join(root, "node_modules/react-native/LICENSE"),
  "utf8",
);
const records = [];
for (const folder of [...folders].sort()) {
  const pkg = JSON.parse(
    await readFile(path.join(folder, "package.json"), "utf8"),
  );
  const texts = [];
  for (const file of await readdir(folder, { withFileTypes: true })) {
    if (
      file.isFile() &&
      /^(licen[cs]e|copying|notice|patents)([.-]|$)/i.test(file.name)
    ) {
      texts.push(await readFile(path.join(folder, file.name), "utf8"));
    }
  }
  if (!texts.length) {
    if (
      ["@react-native/js-polyfills", "@react-native/normalize-colors"].includes(
        pkg.name,
      )
    ) {
      texts.push(reactNativeLicense);
    } else if (pkg.name === "badgin" && pkg.version === "1.2.3") {
      const credits = await readFile(path.join(folder, "README.md"), "utf8");
      texts.push(
        "Author: " + pkg.author,
        credits.slice(credits.lastIndexOf("## License / Credits")),
      );
      texts.push(
        await readFile(
          path.join(root, "public/notices/tinycon-MIT.txt"),
          "utf8",
        ),
      );
    } else {
      throw new Error("Review missing license text for " + pkg.name);
    }
  }
  records.push(
    [pkg.name + " " + pkg.version + " (" + pkg.license + ")", ...texts].join(
      "\n\n",
    ),
  );
}
const notices = records.sort().join("\n\n" + "=".repeat(72) + "\n\n");
await writeFile(
  path.join(root, "public/notices/web-packages.txt"),
  notices.replace(/[^\S\n]+$/gm, "").trimEnd() + "\n",
);
console.log(
  "Collected notices for " + records.length + " production packages.",
);
