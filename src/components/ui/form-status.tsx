/**
 * Form-level error/success line — one pattern for every form.
 * Error wins over success (a failed submit never shows the old success),
 * matching the settings forms this was extracted from. Colors follow
 * the tokens: danger for error, success for confirmation.
 */
export function FormStatus({
  error,
  message,
  className = "",
}: {
  error?: string;
  message?: string;
  className?: string;
}) {
  if (error) {
    return (
      <p className={`text-sm text-danger ${className}`} role="alert">
        {error}
      </p>
    );
  }
  if (message) {
    return (
      <p className={`text-sm text-success ${className}`} role="status">
        {message}
      </p>
    );
  }
  return null;
}
