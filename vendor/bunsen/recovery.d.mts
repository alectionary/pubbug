export function lint(source: string): {
  findings: {
    line: number;
    rule: string;
    title: string;
    detail: string;
    action: string;
    columns: number[];
    related: number[];
  }[];
};
