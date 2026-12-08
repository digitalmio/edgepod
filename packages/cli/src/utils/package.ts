import { consola } from "consola";
import { updatePackage } from "write-package";
import pkg from "../../package.json" with { type: "json" };

export const addScriptsToPackageJson = async (rootPath: string) => {
  const packageJsonPath = `${rootPath}/package.json`;
  await updatePackage(packageJsonPath, {
    scripts: {
      "edgepod:dev": "edgepod dev",
      "edgepod:schema": "edgepod schema generate",
      "edgepod:verify": "edgepod schema verify",
      "edgepod:types":
        "wrangler types -c edgepod/wrangler.json edgepod/.generated/cloudflare-env.d.ts",
      "edgepod:deploy": "edgepod deploy",
    },
    devDependencies: {
      wrangler: "latest",
      "@cloudflare/workers-types": "latest",
      "@edgepod/cli": `^${pkg.version}`,
      "@edgepod/client": `^${pkg.version}`,
      "@edgepod/server": `^${pkg.version}`,
    },
  });

  consola.success("Updated package.json with Edgepod scripts.");
};
