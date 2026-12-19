import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HelpArticleEntity } from './entities/help-article.entity';
import { HelpArticlesService } from './help-articles.service';
import { HelpArticlesController } from './help-articles.controller';

@Module({
  imports: [TypeOrmModule.forFeature([HelpArticleEntity])],
  controllers: [HelpArticlesController],
  providers: [HelpArticlesService],
})
export class HelpArticlesModule {}
