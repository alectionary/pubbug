export const BRAND_MARK_P_PATH =
  "M10.5 8.5H36.5C48.58 8.5 57.73 12.1 62.44 18.7L50.81 18.7C47.71 14.3 42.38 12 35 12H29V49H35C47.4 49 54 42.5 54 30.5C54 30.26 54 30.03 53.99 29.8L65.99 29.8C66 30.03 66 30.26 66 30.5C66 44.5 54.5 52.5 36.5 52.5H29V71Q29 76 34.2 76V79.5H10.5V76Q17.5 76 17.5 71V17Q17.5 12 10.5 12Z";

export const BRAND_MARK_B_PATH =
  "M31.5 22.5H64.5C78.2 22.5 85.2 29 85.2 39.8C85.2 49.2 79.4 55 70.6 56.8C82.4 58.4 89.5 65.2 89.5 74.8C89.5 85.8 81.2 91.5 65.5 91.5H31.2V88Q38.2 88 38.2 83V56.28C41.55 56.26 46.94 55.53 49.7 54.7V56.5H61.2C69.2 56.5 72.8 50.6 72.8 40.4C72.8 30.2 69.2 26 61 26H49.7V35.41C48.45 40.97 44.87 44.21 38.2 45.02V31Q38.2 26 31.5 26ZM49.7 60V88H62.5C72.2 88 76.2 82.6 76.2 74.2C76.2 65.2 72 60 62.2 60Z";

export function BrandMark({
  size = 22,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d={BRAND_MARK_P_PATH} />
      <path fillRule="evenodd" d={BRAND_MARK_B_PATH} />
    </svg>
  );
}
