import { PartialType, OmitType } from '@nestjs/swagger';
import { CreateCustomFieldDefinitionDto } from './create-custom-field-definition.dto';

// entityType and fieldKey are immutable after creation — changing either would
// orphan already-stored values under the old key. Delete and recreate instead.
export class UpdateCustomFieldDefinitionDto extends PartialType(
  OmitType(CreateCustomFieldDefinitionDto, [
    'entityType',
    'fieldKey',
    'dataType',
  ] as const),
) {}
