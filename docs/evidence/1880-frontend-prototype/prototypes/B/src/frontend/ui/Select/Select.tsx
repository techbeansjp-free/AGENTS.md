'use client';
import { Button, FieldError, Label, ListBox, ListBoxItem, Popover, Select as AriaSelect, SelectValue, type SelectProps as AriaSelectProps } from 'react-aria-components';
import styles from './Select.module.scss';

export type SelectOption = { id: string; label: string };
export type SelectProps = Omit<AriaSelectProps<SelectOption>, 'children'> & { label: string; options: SelectOption[]; errorMessage?: string };

export function Select({ label, options, errorMessage, ...props }: SelectProps) {
  return (
    <AriaSelect {...props} className={styles.root}>
      <Label className={styles.label}>
        {label}
        {props.isRequired && <span className={styles.required}>（必須）</span>}
      </Label>
      <Button className={styles.trigger}>
        <SelectValue className={styles.value} />
        <span aria-hidden="true">▼</span>
      </Button>
      <FieldError className={styles.error}>{errorMessage}</FieldError>
      <Popover className={styles.popover}>
        <ListBox items={options} className={styles.listbox}>
          {(item) => <ListBoxItem className={styles.item}>{item.label}</ListBoxItem>}
        </ListBox>
      </Popover>
    </AriaSelect>
  );
}
