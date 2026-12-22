export type Classification =
  "observed" | "established-theory" | "approximation" | "generated" | "hypothetical" | "artistic";

export type Source = {
  title: string;
  publisher: string;
  url: string;
  accessed?: string;
};

export type Entry = {
  id: string;
  title: string;
  beginner: string;
  advanced: string;
  equations?: { tex: string; plain: string; meaning: string }[];
  established: string[];
  limitations: string[];
  classification: Classification;
  sources: Source[];
};
