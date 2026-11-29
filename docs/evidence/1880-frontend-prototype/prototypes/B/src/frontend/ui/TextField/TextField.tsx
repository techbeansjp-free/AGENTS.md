'use client';
import { FieldError, Input, Label, Text, TextField as AriaTextField, type TextFieldProps as AriaTextFieldProps, type ValidationResult } from 'react-aria-components';
import styles from './TextField.module.scss';

export type TextFieldProps = AriaTextFieldProps & {
  label: string;
  description?: string;
  errorMessage?: string | ((v: ValidationResult) => string);
};

export function TextField({ label, description, errorMessage, ...props }: TextFieldProps) {
  return (
    <AriaTextField {...props} className={styles.root}>
      <Label className={styles.label}>
        {label}
        {props.isRequired && <span className={styles.required}>（必須）</span>}
      </Label>
      <Input className={styles.input} />
      {description && <Text slot="description" className={styles.description}>{description}</Text>}
      <FieldError className={styles.error}>{errorMessage}</FieldError>
    </AriaTextField>
  );
}
