import { BadRequestException } from '@nestjs/common';
import { BankDeploymentStatus } from '../../modules/banks/entities/bank.entity';

/**
 * Thin wrapper around BankEntity.deploymentStatus so every call site reads
 * status through one place. Kept even though the column read is now a
 * one-liner because BanksService.deploy()/undeploy() and any future
 * "is this bank allowed to do X yet" check should keep going through
 * assertDeployed() rather than re-implementing the DRAFT/ACTIVE check.
 */
export class BankDeployment {
  static getStatus(
    bank: { deploymentStatus?: BankDeploymentStatus | null } | null | undefined,
  ): BankDeploymentStatus {
    return bank?.deploymentStatus === BankDeploymentStatus.DRAFT
      ? BankDeploymentStatus.DRAFT
      : BankDeploymentStatus.ACTIVE;
  }

  static assertDeployed(bank: {
    name: string;
    deploymentStatus?: BankDeploymentStatus | null;
  }): void {
    if (this.getStatus(bank) === BankDeploymentStatus.DRAFT) {
      throw new BadRequestException(
        `'${bank.name}' has not been deployed yet. An administrator must complete the bank's deploy checklist (branches, staff, products, number ranges) before banking activities can begin.`,
      );
    }
  }
}
