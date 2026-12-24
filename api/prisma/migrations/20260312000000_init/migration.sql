-- CreateTable
CREATE TABLE `households` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL DEFAULT 'Finanças a Dois',
    `partner1Name` VARCHAR(80) NOT NULL DEFAULT 'Lucas',
    `partner1AvatarColor` CHAR(7) NOT NULL DEFAULT '#1976D2',
    `partner1Balance` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `partner2Name` VARCHAR(80) NOT NULL DEFAULT 'Stefani',
    `partner2AvatarColor` CHAR(7) NOT NULL DEFAULT '#D81B60',
    `partner2Balance` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `monthReference` CHAR(7) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `users` (
    `id` CHAR(36) NOT NULL,
    `householdId` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `passwordHash` VARCHAR(255) NOT NULL,
    `role` ENUM('OWNER', 'MEMBER') NOT NULL DEFAULT 'MEMBER',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    INDEX `users_householdId_idx`(`householdId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refresh_sessions` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `refresh_sessions_tokenHash_key`(`tokenHash`),
    INDEX `refresh_sessions_userId_revokedAt_idx`(`userId`, `revokedAt`),
    INDEX `refresh_sessions_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invitations` (
    `id` CHAR(36) NOT NULL,
    `householdId` CHAR(36) NOT NULL,
    `createdById` CHAR(36) NULL,
    `email` VARCHAR(191) NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `acceptedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `invitations_tokenHash_key`(`tokenHash`),
    INDEX `invitations_householdId_acceptedAt_expiresAt_idx`(`householdId`, `acceptedAt`, `expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `incomes` (
    `id` CHAR(36) NOT NULL,
    `householdId` CHAR(36) NOT NULL,
    `description` VARCHAR(180) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `date` DATE NOT NULL,
    `month` CHAR(7) NOT NULL,
    `recipient` ENUM('LUCAS', 'STEFANI', 'CONJUNTO') NOT NULL,
    `category` VARCHAR(60) NULL,
    `notes` TEXT NULL,
    `isReceived` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `incomes_householdId_month_idx`(`householdId`, `month`),
    INDEX `incomes_householdId_recipient_idx`(`householdId`, `recipient`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `goals` (
    `id` CHAR(36) NOT NULL,
    `householdId` CHAR(36) NOT NULL,
    `title` VARCHAR(180) NOT NULL,
    `category` VARCHAR(60) NOT NULL,
    `targetAmount` DECIMAL(15, 2) NOT NULL,
    `currentAmount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `targetDate` VARCHAR(50) NOT NULL,
    `monthlyAmount` DECIMAL(15, 2) NULL,
    `debitResponsible` ENUM('LUCAS', 'STEFANI', 'AMBOS') NULL,
    `lucasAmount` DECIMAL(15, 2) NULL,
    `stefaniAmount` DECIMAL(15, 2) NULL,
    `isAutomatic` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `goals_householdId_idx`(`householdId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `goal_contributions` (
    `id` CHAR(36) NOT NULL,
    `goalId` CHAR(36) NOT NULL,
    `householdId` CHAR(36) NOT NULL,
    `contributor` ENUM('LUCAS', 'STEFANI', 'CONJUNTO') NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `lucasAmount` DECIMAL(15, 2) NULL,
    `stefaniAmount` DECIMAL(15, 2) NULL,
    `date` DATE NOT NULL,
    `isAutomatic` BOOLEAN NOT NULL DEFAULT false,
    `referenceMonth` CHAR(7) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `goal_contributions_householdId_date_idx`(`householdId`, `date`),
    INDEX `goal_contributions_goalId_date_idx`(`goalId`, `date`),
    UNIQUE INDEX `goal_contributions_goalId_referenceMonth_key`(`goalId`, `referenceMonth`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `debt_plans` (
    `id` CHAR(36) NOT NULL,
    `householdId` CHAR(36) NOT NULL,
    `title` VARCHAR(180) NOT NULL,
    `totalAmount` DECIMAL(15, 2) NOT NULL,
    `totalInstallments` INTEGER NOT NULL,
    `installmentAmount` DECIMAL(15, 2) NOT NULL,
    `paidInstallments` INTEGER NOT NULL DEFAULT 0,
    `startMonth` CHAR(7) NOT NULL,
    `category` VARCHAR(60) NOT NULL,
    `responsible` ENUM('LUCAS', 'STEFANI', 'CONJUNTO') NOT NULL,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `debt_plans_householdId_startMonth_idx`(`householdId`, `startMonth`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `debt_payments` (
    `id` CHAR(36) NOT NULL,
    `debtPlanId` CHAR(36) NOT NULL,
    `householdId` CHAR(36) NOT NULL,
    `installmentNumber` INTEGER NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `paidAt` DATE NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `debt_payments_householdId_paidAt_idx`(`householdId`, `paidAt`),
    UNIQUE INDEX `debt_payments_debtPlanId_installmentNumber_key`(`debtPlanId`, `installmentNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bills` (
    `id` CHAR(36) NOT NULL,
    `householdId` CHAR(36) NOT NULL,
    `title` VARCHAR(180) NOT NULL,
    `category` VARCHAR(60) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `dueDate` DATE NOT NULL,
    `month` CHAR(7) NOT NULL,
    `responsible` ENUM('LUCAS', 'STEFANI', 'CONJUNTO') NOT NULL,
    `isPaid` BOOLEAN NOT NULL DEFAULT false,
    `paidAt` DATE NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `bills_householdId_month_idx`(`householdId`, `month`),
    INDEX `bills_householdId_isPaid_dueDate_idx`(`householdId`, `isPaid`, `dueDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `financial_transactions` (
    `id` CHAR(36) NOT NULL,
    `householdId` CHAR(36) NOT NULL,
    `title` VARCHAR(180) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `category` VARCHAR(60) NOT NULL,
    `type` ENUM('EXPENSE', 'INCOME') NOT NULL,
    `paidBy` ENUM('LUCAS', 'STEFANI', 'CONJUNTO') NOT NULL,
    `date` DATE NOT NULL,
    `month` CHAR(7) NOT NULL,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `financial_transactions_householdId_month_idx`(`householdId`, `month`),
    INDEX `financial_transactions_householdId_type_idx`(`householdId`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `balance_movements` (
    `id` CHAR(36) NOT NULL,
    `householdId` CHAR(36) NOT NULL,
    `actorId` CHAR(36) NULL,
    `source` ENUM('OPENING_BALANCE', 'MANUAL_ADJUSTMENT', 'INCOME', 'GOAL_CONTRIBUTION', 'DEBT_PAYMENT', 'BILL', 'TRANSACTION') NOT NULL,
    `sourceId` CHAR(36) NOT NULL,
    `description` VARCHAR(255) NOT NULL,
    `lucasDelta` DECIMAL(15, 2) NOT NULL,
    `stefaniDelta` DECIMAL(15, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `balance_movements_householdId_createdAt_idx`(`householdId`, `createdAt`),
    INDEX `balance_movements_source_sourceId_idx`(`source`, `sourceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `households`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refresh_sessions` ADD CONSTRAINT `refresh_sessions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `households`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `incomes` ADD CONSTRAINT `incomes_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `households`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `goals` ADD CONSTRAINT `goals_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `households`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `goal_contributions` ADD CONSTRAINT `goal_contributions_goalId_fkey` FOREIGN KEY (`goalId`) REFERENCES `goals`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `goal_contributions` ADD CONSTRAINT `goal_contributions_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `households`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `debt_plans` ADD CONSTRAINT `debt_plans_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `households`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `debt_payments` ADD CONSTRAINT `debt_payments_debtPlanId_fkey` FOREIGN KEY (`debtPlanId`) REFERENCES `debt_plans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `debt_payments` ADD CONSTRAINT `debt_payments_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `households`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `bills` ADD CONSTRAINT `bills_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `households`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `financial_transactions` ADD CONSTRAINT `financial_transactions_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `households`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `balance_movements` ADD CONSTRAINT `balance_movements_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `households`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `balance_movements` ADD CONSTRAINT `balance_movements_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

