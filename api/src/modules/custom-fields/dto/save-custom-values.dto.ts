import { IsObject } from 'class-validator';

/** Body of every "save custom fields" route: { fieldKey: value }.
 *  A key sent as null or '' clears that value. */
export class SaveCustomValuesDto {
  @IsObject()
  values: Record<string, any>;
}
