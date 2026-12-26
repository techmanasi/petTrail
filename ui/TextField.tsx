import { useId } from "react";
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

interface TextFieldBaseProps {
  label: string;
  hint?: string;
  error?: string;
  className?: string;
}

export type SingleLineTextFieldProps = TextFieldBaseProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, "children"> & {
    multiline?: false;
    rows?: never;
  };

export type MultiLineTextFieldProps = TextFieldBaseProps &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "children"> & {
    multiline: true;
  };

export type TextFieldProps = SingleLineTextFieldProps | MultiLineTextFieldProps;

export function TextField(props: TextFieldProps) {
  const generatedId = useId();
  const { label, hint, error, className, id } = props;
  const fieldId = id ?? generatedId;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const wrapperClass = className ? `pt-field ${className}` : "pt-field";

  let control: ReactNode;
  if (props.multiline) {
    const {
      multiline: _multiline,
      rows = 3,
      "aria-describedby": callerDescribedBy,
      "aria-invalid": callerInvalid,
      ...rest
    } = props;
    delete (rest as Partial<TextFieldBaseProps>).label;
    delete (rest as Partial<TextFieldBaseProps>).hint;
    delete (rest as Partial<TextFieldBaseProps>).error;
    delete (rest as Partial<TextFieldBaseProps>).className;
    delete (rest as { id?: string }).id;
    void _multiline;

    const describedBy =
      [hintId, errorId, callerDescribedBy].filter(Boolean).join(" ") || undefined;

    control = (
      <textarea
        {...rest}
        id={fieldId}
        rows={rows}
        className="pt-field-control pt-field-textarea"
        aria-describedby={describedBy}
        aria-invalid={error ? true : callerInvalid}
      />
    );
  } else {
    const {
      multiline: _multiline,
      rows: _rows,
      type = "text",
      "aria-describedby": callerDescribedBy,
      "aria-invalid": callerInvalid,
      ...rest
    } = props;
    delete (rest as Partial<TextFieldBaseProps>).label;
    delete (rest as Partial<TextFieldBaseProps>).hint;
    delete (rest as Partial<TextFieldBaseProps>).error;
    delete (rest as Partial<TextFieldBaseProps>).className;
    delete (rest as { id?: string }).id;
    void _multiline;
    void _rows;

    const describedBy =
      [hintId, errorId, callerDescribedBy].filter(Boolean).join(" ") || undefined;

    control = (
      <input
        {...rest}
        id={fieldId}
        type={type}
        className="pt-field-control"
        aria-describedby={describedBy}
        aria-invalid={error ? true : callerInvalid}
      />
    );
  }

  return (
    <div className={wrapperClass}>
      <label className="pt-field-label" htmlFor={fieldId}>
        {label}
      </label>
      {control}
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
