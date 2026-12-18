import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { CatalogService } from './catalog.service.js';
import { CompareQueryDto } from './dtos/compare-query.dto.js';
import { PublicProductsQueryDto } from './dtos/public-products-query.dto.js';
import { RelatedQueryDto } from './dtos/related-query.dto.js';

/** Public catalog. `compare` is declared before `:id` so it is not read as an id. */
@Controller('products')
export class PublicProductsController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  findAll(@Query() query: PublicProductsQueryDto) {
    return this.catalogService.findAll(query);
  }

  @Get('compare')
  compare(@Query() query: CompareQueryDto) {
    return this.catalogService.compare(query.ids);
  }

  @Get(':id/related')
  related(@Param('id', ParseUUIDPipe) id: string, @Query() query: RelatedQueryDto) {
    return this.catalogService.related(id, query.limit);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogService.findOne(id);
  }
}
