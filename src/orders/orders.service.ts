import { HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from 'generated/prisma/client';
import { CreateOrderDto } from './dto/create-order.dto';
import { envs } from 'src/config';
import { RpcException } from '@nestjs/microservices';
import { OrderPaginationDto } from './dto/order-pagination.dto';
import { ChangeOrderStatusDto } from './dto';




@Injectable()
export class OrdersService extends PrismaClient implements OnModuleInit {

  constructor() {
    const adapter = new PrismaPg({ connectionString: envs.databaseUrl });
    super({ adapter });
  }

  private readonly logger = new Logger('OrdersService');

  async onModuleInit() {
    await this.$connect();
    this.logger.log('OrdersService initialized and connected to the database');
  }

  create(createOrderDto: CreateOrderDto) {

    return {
      'service': 'Orders Microservice',
      createOrderDto: createOrderDto
    }

    // return this.order.create(
    //   {
    //     data: {
    //       ...createOrderDto,
    //     }
    //   }
    // )
  }

  async findAll(orderPaginationDto: OrderPaginationDto) {
    const totalPages = await this.order.count({
        where: {
        status: orderPaginationDto.status
      }
    });

    const currentPage = orderPaginationDto.page;
    const perPage = orderPaginationDto.limit;

    return {
      data: await this.order.findMany({
        skip: (currentPage - 1) * perPage,
        take: perPage,
        where: {
          status: orderPaginationDto.status
        }
      }),
      metadata: {
        total: totalPages,
        page: currentPage,
        lastPage: Math.ceil(totalPages / perPage)
      }
    }
  }

  async findOne(id: string) {

    const order = await this.order.findFirst({ where: { id } });

    if (!order) {
      throw new RpcException(
        {
          status: HttpStatus.NOT_FOUND,
          message: `Order with id ${id} not found`
        }
      )
    }

    return order;
  }

  async changeOrderStatus(changeOrderStatusDto: ChangeOrderStatusDto) {

    const { id, status } = changeOrderStatusDto;

    const order = await this.findOne(id);

    if (order.status === status) {
      return order;
    }

    return this.order.update({
      where: { id },
      data: {
        status: status

      }
    })

  }

}
