import { mkdtemp, mkdir, writeFile, copyFile, rm, chmod } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = await mkdtemp(join(tmpdir(), "pubbug-pack-"));
try {
  const pkg = join(dir, "package");
  await mkdir(pkg);
  await copyFile("LICENSE", join(pkg, "LICENSE"));
  await copyFile("bin/pubbug-studio.mjs", join(pkg, "studio.mjs"));
  await chmod(join(pkg, "studio.mjs"), 0o755);
  await writeFile(join(pkg, "package.json"), JSON.stringify({
    name:"pubbug-companion", version:"1.1.0", private:true, license:"MIT",
    engines:{node:">=22.13.0"}, bin:{"pubbug-companion":"studio.mjs"}
  }));
  execFileSync("tar", ["-czf","public/companion.tgz","-C",dir,"package"], {env:{...process.env,COPYFILE_DISABLE:"1"}});
} finally {
  await rm(dir,{recursive:true,force:true});
}
