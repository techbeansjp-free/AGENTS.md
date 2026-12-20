/** Reproduce the self-contained CommonMark tokenizer and its bundled dependency licenses. */
import {buildParserBundle} from './build-parser-bundle.mjs';
await buildParserBundle({name:'markdown-parser',contents:'export {parse, preprocess, postprocess} from "micromark";'});
