import { z } from 'zod';

/** Geschäftsjahr in Pfad- und Query-Parametern (jahr, bis); begrenzt, damit Berechnungen über Jahre nicht ausufern. */
export const JahrSchema = z.coerce.number().int().min(2000).max(2100);
