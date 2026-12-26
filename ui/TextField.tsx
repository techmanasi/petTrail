import { useId } from "react";
import type { ChangeEventHandler, FocusEventHandler, HTMLAttributes, HTMLInputTypeAttribute } from "react";

export interface TextFieldProps {
  label: string;
  id?: string;
  name?: string;
  type?: HTMLInputTypeAttribute;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  hint?: string;
  error?: string;
  multiline?: boolean;
  rows?: number;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  maxLength?: number;
  autoComplete?: string;
  inputMode?: HTMLAttributes<HTMLElement>["inputMode"];
  onChange?: ChangeEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onBlur?: FocusEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  onFocus?: FocusEventHandler<HTMLInputElement | HTMLTextAreaElement>;
  className?: string;
}

export function TextField({
  label,
  id,
  name,
  type = "text",
  value,
  defaultValue,
  placeholder,
  hint,
  error,
  multiline = false,
  rows = 3,
  required,
  disabled,
  readOnly,
  maxLength,
  autoComplete,
  inputMode,
  onChange,
  onBlur,
  onFocus,
  className,
}: TextFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  const wrapperClass = className ? `pt-field ${className}` : "pt-field";

  return (
    <div className={wrapperClass}>
      <label className="pt-field-label" htmlFor={fieldId}>
        {label}
      </label>
      {multiline ? (
        <textarea
          id={fieldId}
          name={name}
          className="pt-field-control pt-field-textarea"
          value={value}
          defaultValue={defaultValue}
          placeholder={placeholder}
          rows={rows}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          maxLength={maxLength}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onChange={onChange}
          onBlur={onBlur}
          onFocus={onFocus}
        />
      ) : (
        <input
          id={fieldId}
          name={name}
          type={type}
          className="pt-field-control"
          value={value}
          defaultValue={defaultValue}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          maxLength={maxLength}
          autoComplete={autoComplete}
          inputMode={inputMode}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onChange={onChange}
          onBlur={onBlur}
          onFocus={onFocus}
        />
      )}
      {hint ? (
        <span id={hintId} className="pt-field-hint">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} role="alert" className="pt-field-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}
