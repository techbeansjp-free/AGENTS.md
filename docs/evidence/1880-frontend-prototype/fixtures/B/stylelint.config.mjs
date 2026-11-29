// 検査6（SCSS）だけのStylelintの設定。他のStylelintの規則は使わない（docs/evidence/1880-frontend-stack/TOKEN_FORM.md）。
export default {
  customSyntax: 'postcss-scss',
  ignoreFiles: ['src/frontend/design/generated/**'],
  plugins: ['./tools/stylelint-no-raw-values.mjs'],
  rules: {'asc1880/no-raw-values': [true, {projectRoot: import.meta.dirname}]},
};
