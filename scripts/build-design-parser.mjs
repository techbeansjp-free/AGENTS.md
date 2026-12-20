/** Reproduce the self-contained JavaScript and regular expression parsers and their bundled licenses. */
import {buildParserBundle} from './build-parser-bundle.mjs';

// Use the parser's public AST directly, without the formatter's AST normalization or source patches.
// Keep the syntax and recoverable-error behavior of the warning scanner's previous parser entry.
const contents=String.raw`
import {parse} from '@babel/parser';
export {RegExpParser} from '@eslint-community/regexpp';

const proposals=[
 'doExpressions','exportDefaultFrom','functionBind','functionSent','throwExpressions',
 ['partialApplication',{version:'2018-07'}],'decorators','moduleBlocks','asyncDoExpressions',
 'destructuringPrivate','decoratorAutoAccessors','sourcePhaseImports','deferredImportEvaluation',
 ['optionalChainingAssign',{version:'2023-07'}],['discardBinding',{syntaxType:'void'}],
];
const recoverable=new Set([
 'StrictNumericEscape','StrictWith','StrictOctalLiteral','StrictDelete','StrictEvalArguments',
 'StrictEvalArgumentsBinding','StrictFunction','ForInOfLoopInitializer','ParamDupe','RestTrailingComma',
 'UnsupportedParameterDecorator','UnterminatedJsxContent','UnexpectedReservedWord',
 'ModuleAttributesWithDuplicateKeys','InvalidEscapeSequenceTemplate','NonAbstractClassHasAbstractMethod',
 'PatternIsOptional','VarRedeclaration','InvalidPrivateFieldResolution','DuplicateExport',
 'DeclarationMissingInitializer','DecoratorAbstractMethod',
]);
function scriptParser(ts){
 return {parse(text,{filepath}={}){
  // An explicit .cjs file uses CommonJS. Keep the module syntax used in TS files, including .cts.
  const sourceType=typeof filepath==='string'&&/\.cjs$/i.test(filepath)?'commonjs':'module';
  const options={
   sourceType,allowImportExportEverywhere:true,allowSuperOutsideMethod:true,allowUndeclaredExports:true,
   errorRecovery:true,createParenthesizedExpressions:true,createImportExpressions:true,attachComment:false,
   ...(sourceType==='module'?{allowReturnOutsideFunction:true,allowNewTargetOutsideFunction:true}:{}),
  };
  const dialects=ts?[['jsx','typescript'],['typescript']]:[['jsx']];
  const intrinsic=/%[A-Z]/.test(text);
  const extras=text.includes('|>')?[
   [['pipelineOperator',{proposal:'hack',topicToken:'%'}]],
   [['pipelineOperator',{proposal:'fsharp'}]],
   ...(intrinsic?[['v8intrinsic']]:[]),
  ]:intrinsic?[['v8intrinsic']]:[[]];
  let last;
  for(const extra of extras)for(const dialect of dialects){
   try{
    const result=parse(text,{...options,plugins:[...proposals,...dialect,...extra]});
    const fatal=result.errors.find(error=>!recoverable.has(error.reasonCode));
    if(fatal)throw fatal;
    return result;
   }catch(error){last=error;}
  }
  throw last;
 }};
}
export const scriptParsers={babel:scriptParser(false),'babel-ts':scriptParser(true)};
`;
await buildParserBundle({name:'design-parser',contents});
