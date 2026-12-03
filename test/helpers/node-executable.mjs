import fs from 'node:fs';import {pathToFileURL} from 'node:url';

// Write a fake executable (git, a Host, ...) whose body is ES module source.
// An extensionless "#!node" file is read as CommonJS by Node.js releases without module syntax detection
// (before 20.19 and 22.7, such as 20.12), so `import` there fails with exit 1 before the fake runs (#2029).
// The body goes to a sibling .mjs file, and the extensionless file only loads it with import(), which CommonJS allows.
// The process, its pid, argv[1] (the extensionless path), stdin, exit status and signals stay those of the fake.
export function writeNodeExecutable(file,source,mode=0o755){
 const module=`${file}.mjs`;fs.writeFileSync(module,source,{mode:0o644});
 fs.writeFileSync(file,`#!${process.execPath}\nimport(${JSON.stringify(pathToFileURL(module).href)});\n`,{mode});
 return file;
}
