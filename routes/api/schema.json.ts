import { defineHandler } from "void";
import { z } from "zod";

import {
  ApiError,
  ApplyInput,
  Brief,
  Export,
  ListQuery,
  NewSignal,
  RecurInput,
  Signal,
  SignalDetail,
  SignalPatch,
  Similar,
  SimilarQuery,
  TriageInput,
} from "../../src/core/schema";

// JSON Schema of what the API reads and returns, so agents can learn the shapes.
const input = { io: "input", unrepresentable: "any" } as const;
const output = { io: "output", unrepresentable: "any" } as const;

const document = {
  requests: {
    NewSignal: z.toJSONSchema(NewSignal, input),
    SignalPatch: z.toJSONSchema(SignalPatch, input),
    TriageInput: z.toJSONSchema(TriageInput, input),
    ApplyInput: z.toJSONSchema(ApplyInput, input),
    RecurInput: z.toJSONSchema(RecurInput, input),
    ListQuery: z.toJSONSchema(ListQuery, input),
    SimilarQuery: z.toJSONSchema(SimilarQuery, input),
  },
  responses: {
    Signal: z.toJSONSchema(Signal, output),
    SignalDetail: z.toJSONSchema(SignalDetail, output),
    Similar: z.toJSONSchema(Similar, output),
    Brief: z.toJSONSchema(Brief, output),
    Export: z.toJSONSchema(Export, output),
    ApiError: z.toJSONSchema(ApiError, output),
  },
};

export const GET = defineHandler((c) => c.json(document));
