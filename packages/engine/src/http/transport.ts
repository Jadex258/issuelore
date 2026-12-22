export type HttpRequest = {
  url: string;
  method: "GET";
  headers: Readonly<Record<string, string>>;
};

export type HttpResponse = {
  status: number;
  headers: Record<string, string>;
  body: string;
  url: string;
};

export interface HttpTransport {
  send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse>;
}

export type Sleep = (milliseconds: number, signal?: AbortSignal) => Promise<void>;
