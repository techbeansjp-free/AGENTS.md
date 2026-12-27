/**
 * The one table of syntax kinds for the branch graph (scripts/branch-cfg.mjs): every node type the parsers can give
 * (ESTree from espree, and typescript-eslint's for TypeScript), with the basic element it is reported under, whether it
 * is a branch point, and how it may throw. A node type that is not here fails the extraction: no kind is skipped
 * silently. The test checks that the table covers every visitor key of both parsers.
 *
 * The elements are labels for the report, not the shape of the analysis (the analysis is the control flow of ESLint's
 * code path analysis, with the branch points and the implicit exception edges added here):
 *   var      変数・参照      names, declarations, patterns, import and export
 *   branch   比較・分岐      a point where the flow divides
 *   loop     ループ・再帰    a loop (recursion is a cycle of the call graph, not a syntax kind)
 *   op       演算            arithmetic, comparison, strings, conversion
 *   call     呼び出しと戻り  calls, returns, jumps, functions and classes
 *   async    並行            await, yield
 *   code     (構造)          statements and blocks that only hold others; literals
 *   type     (型だけ)        TypeScript types: removed before the code runs, never a branch or a throw
 * (入出力 is a property of the callee, read with the calls; it is no syntax kind.)
 *
 * throws: why evaluating the node may throw, or null. A call runs code that may throw; reading a property may run a
 * getter or read from null; await takes a rejection as a throw; yield takes a generator's throw(); iterating runs the
 * iterator; a pattern reads properties or iterates. Not modelled (OUTSIDE in scripts/branch-cfg.mjs): a ReferenceError
 * of an undeclared or not yet initialised name, and conversions (valueOf, toString) inside operators.
 */

const group=(element,types,extra={})=>Object.fromEntries(types.trim().split(/\s+/).map(type=>[type,{element,branch:null,throws:null,...extra}]));

export const SYNTAX={
 ...group('code','Program BlockStatement EmptyStatement ExpressionStatement DebuggerStatement Literal TemplateElement TemplateLiteral ClassBody StaticBlock'),
 ...group('code','JSXAttribute JSXClosingElement JSXClosingFragment JSXElement JSXEmptyExpression JSXExpressionContainer JSXFragment JSXIdentifier JSXMemberExpression JSXNamespacedName JSXOpeningElement JSXOpeningFragment JSXSpreadAttribute JSXSpreadChild JSXText'),
 ...group('var','Identifier PrivateIdentifier ThisExpression Super MetaProperty VariableDeclaration VariableDeclarator RestElement Property PropertyDefinition AccessorProperty ImportDeclaration ImportSpecifier ImportDefaultSpecifier ImportNamespaceSpecifier ImportAttribute ExportNamedDeclaration ExportDefaultDeclaration ExportAllDeclaration ExportSpecifier ExperimentalRestProperty ArrayExpression ObjectExpression SequenceExpression'),
 // A pattern reads the properties of the value, or iterates it.
 ArrayPattern:{element:'var',branch:null,throws:'iterate'},
 ObjectPattern:{element:'var',branch:null,throws:'member'},
 SpreadElement:{element:'var',branch:null,throws:'iterate'},
 ExperimentalSpreadProperty:{element:'var',branch:null,throws:'member'},
 AssignmentPattern:{element:'branch',branch:'default',throws:null},
 AssignmentExpression:{element:'var',branch:null,throws:null,logical:'logical-assign'},
 ...group('op','BinaryExpression UnaryExpression UpdateExpression'),
 MemberExpression:{element:'var',branch:null,throws:'member',optional:'optional'},
 IfStatement:{element:'branch',branch:'if',throws:null},
 ConditionalExpression:{element:'branch',branch:'conditional',throws:null},
 LogicalExpression:{element:'branch',branch:'logical',throws:null},
 SwitchStatement:{element:'branch',branch:'switch',throws:null},
 SwitchCase:{element:'branch',branch:null,throws:null},
 TryStatement:{element:'branch',branch:'try',throws:null},
 CatchClause:{element:'branch',branch:null,throws:null},
 ChainExpression:{element:'branch',branch:null,throws:null},
 ForStatement:{element:'loop',branch:'for',throws:null},
 ForInStatement:{element:'loop',branch:'for-in',throws:null},
 ForOfStatement:{element:'loop',branch:'for-of',throws:'iterate'},
 WhileStatement:{element:'loop',branch:'while',throws:null},
 DoWhileStatement:{element:'loop',branch:'do-while',throws:null},
 LabeledStatement:{element:'loop',branch:null,throws:null},
 ...group('call','FunctionDeclaration FunctionExpression ArrowFunctionExpression ClassDeclaration ClassExpression MethodDefinition ReturnStatement BreakStatement ContinueStatement'),
 CallExpression:{element:'call',branch:null,throws:'call',optional:'optional',call:true},
 NewExpression:{element:'call',branch:null,throws:'call',call:true},
 TaggedTemplateExpression:{element:'call',branch:null,throws:'call',call:true},
 ImportExpression:{element:'call',branch:null,throws:null,call:true},
 // A decorator is a call when the class is defined.
 Decorator:{element:'call',branch:null,throws:'call'},
 ThrowStatement:{element:'call',branch:null,throws:'throw'},
 AwaitExpression:{element:'async',branch:null,throws:'await'},
 YieldExpression:{element:'async',branch:null,throws:'yield'},
 // with cannot be written in a module (every file is read as one, so a with fails to parse, never skipped).
 WithStatement:{element:'var',branch:null,throws:null},
 // TypeScript that stays in the code when the types are removed.
 TSAsExpression:{element:'code',branch:null,throws:null},
 TSSatisfiesExpression:{element:'code',branch:null,throws:null},
 TSNonNullExpression:{element:'code',branch:null,throws:null},
 TSTypeAssertion:{element:'code',branch:null,throws:null},
 TSInstantiationExpression:{element:'code',branch:null,throws:null},
 TSParameterProperty:{element:'var',branch:null,throws:null},
 TSEnumDeclaration:{element:'var',branch:null,throws:null},
 TSEnumBody:{element:'var',branch:null,throws:null},
 TSEnumMember:{element:'var',branch:null,throws:null},
 TSModuleDeclaration:{element:'var',branch:null,throws:null},
 TSModuleBlock:{element:'code',branch:null,throws:null},
 TSImportEqualsDeclaration:{element:'var',branch:null,throws:null},
 TSExternalModuleReference:{element:'var',branch:null,throws:null},
 TSExportAssignment:{element:'var',branch:null,throws:null},
 TSNamespaceExportDeclaration:{element:'type',branch:null,throws:null},
 TSAbstractMethodDefinition:{element:'type',branch:null,throws:null},
 TSAbstractPropertyDefinition:{element:'type',branch:null,throws:null},
 TSAbstractAccessorProperty:{element:'type',branch:null,throws:null},
 TSDeclareFunction:{element:'type',branch:null,throws:null},
 TSEmptyBodyFunctionExpression:{element:'type',branch:null,throws:null},
 ...group('type',`TSAbstractKeyword TSAnyKeyword TSArrayType TSAsyncKeyword TSBigIntKeyword TSBooleanKeyword TSCallSignatureDeclaration
  TSClassImplements TSConditionalType TSConstructorType TSConstructSignatureDeclaration TSDeclareKeyword TSExportKeyword TSFunctionType
  TSImportType TSIndexedAccessType TSIndexSignature TSInferType TSInterfaceBody TSInterfaceDeclaration TSInterfaceHeritage TSIntersectionType
  TSIntrinsicKeyword TSLiteralType TSMappedType TSMethodSignature TSNamedTupleMember TSNeverKeyword TSNullKeyword TSNumberKeyword
  TSObjectKeyword TSOptionalType TSPrivateKeyword TSPropertySignature TSProtectedKeyword TSPublicKeyword TSQualifiedName TSReadonlyKeyword
  TSRestType TSStaticKeyword TSStringKeyword TSSymbolKeyword TSTemplateLiteralType TSThisType TSTupleType TSTypeAliasDeclaration
  TSTypeAnnotation TSTypeLiteral TSTypeOperator TSTypeParameter TSTypeParameterDeclaration TSTypeParameterInstantiation TSTypePredicate
  TSTypeQuery TSTypeReference TSUndefinedKeyword TSUnionType TSUnknownKeyword TSVoidKeyword`),
};

/** The logical assignment operators: `a &&= b` evaluates b only on one side of a. */
export const LOGICAL_ASSIGN=new Set(['&&=','||=','??=']);

/**
 * The row of one ESTree node, with the branch kind it has as written (a logical assignment, an optional link); throws
 * when the type is not in the table.
 */
export function syntaxOf(node){
 const row=Object.hasOwn(SYNTAX,node.type)?SYNTAX[node.type]:null;
 if(!row)throw Error(`構文の種類 ${node.type} が対応表（scripts/branch-cfg-syntax.mjs）に無い。黙って読み飛ばさない`);
 if(row.logical&&LOGICAL_ASSIGN.has(node.operator))return {...row,element:'branch',branch:row.logical};
 if(row.optional&&node.optional)return {...row,element:'branch',branch:row.optional};
 return row;
}
