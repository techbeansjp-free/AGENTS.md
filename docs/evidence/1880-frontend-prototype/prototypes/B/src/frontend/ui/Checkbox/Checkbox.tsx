'use client';
import { Checkbox as AriaCheckbox, type CheckboxProps as AriaCheckboxProps } from 'react-aria-components';
import { useId, type ReactNode } from 'react';
import styles from './Checkbox.module.scss';

export type CheckboxProps = Omit<AriaCheckboxProps, 'children'> & { children: ReactNode; errorMessage?: string };

// React Aria ComponentsのCheckboxはFieldErrorを持たないので、誤りの文をaria-describedbyで結ぶ。
export function Checkbox({ children, errorMessage, ...props }: CheckboxProps) {
  const errorId = useId();
  const invalid = Boolean(errorMessage);
  return (
    <div className={styles.field}>
      <AriaCheckbox {...props} isInvalid={invalid} aria-describedby={invalid ? errorId : undefined} className={styles.root}>
        {({ isSelected }) => (
          <>
            <span className={styles.box} aria-hidden="true">{isSelected ? '✓' : ''}</span>
            <span>{children}</span>
          </>
        )}
      </AriaCheckbox>
      {invalid && <span id={errorId} className={styles.error}>{errorMessage}</span>}
    </div>
  );
}
