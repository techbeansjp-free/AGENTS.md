'use client';
import { DateField as AriaDateField, DateInput, DateSegment, FieldError, Label, Text, type DateFieldProps as AriaDateFieldProps, type DateValue } from 'react-aria-components';
import styles from './DateField.module.scss';

export type DateFieldProps = AriaDateFieldProps<DateValue> & { label: string; description?: string; errorMessage?: string };

export function DateField({ label, description, errorMessage, ...props }: DateFieldProps) {
  return (
    <AriaDateField {...props} className={styles.root}>
      <Label className={styles.label}>{label}</Label>
      <DateInput className={styles.input}>{(segment) => <DateSegment segment={segment} className={styles.segment} />}</DateInput>
      {description && <Text slot="description" className={styles.description}>{description}</Text>}
      <FieldError className={styles.error}>{errorMessage}</FieldError>
    </AriaDateField>
  );
}
