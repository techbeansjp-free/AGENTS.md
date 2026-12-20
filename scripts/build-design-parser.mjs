/** Reproduce the self-contained JavaScript and regular expression parsers and their bundled dependency licenses. */
import {buildParserBundle} from './build-parser-bundle.mjs';
await buildParserBundle({name:'design-parser',contents:'export {parsers as scriptParsers} from "prettier/plugins/babel"; export {RegExpParser} from "@eslint-community/regexpp";',thirdPartyNotices:true});
