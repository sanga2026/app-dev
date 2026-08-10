import { PartialType } from '@nestjs/swagger';
import { CreateCustomFieldDefinitionDto } from './create-custom-field-definition.dto';

// entityType, fieldKey, and dataType are immutable after creation — changing
// any of them would orphan already-stored values under the old key/shape.
// Delete and recreate instead. Plain PartialType (not OmitType) so resending
// the full loaded definition unchanged isn't rejected outright by the global
// forbidNonWhitelisted ValidationPipe — CustomFieldsService.update() enforces
// the immutability itself with a friendly message (see
// feedback_omittype_forbidnonwhitelisted_bug in project memory for why).
export class UpdateCustomFieldDefinitionDto extends PartialType(
  CreateCustomFieldDefinitionDto,
) {}
