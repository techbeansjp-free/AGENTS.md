// #2220 故障注入の子process。run.mjs checkだけが起動する。
// 引数：<source.db> <投影dir> <拡張path> <故障注入点>
import { buildGeneration } from './projector.mjs';

const [sourcePath, dir, extPath, fault] = process.argv.slice(2);
buildGeneration(sourcePath, dir, extPath, { fault });
process.stdout.write('completed\n');
