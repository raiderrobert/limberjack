declare module "svgpath/lib/path_parse.js" {
  export default function parse(s: string): {
    err: string;
    segments: [string, ...number[]][];
  };
}
declare module "svgpath/lib/a2c.js" {
  export default function arc(...args: number[]): number[][];
}
