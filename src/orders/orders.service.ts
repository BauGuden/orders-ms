import { HttpStatus, Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from 'generated/prisma/client';
import { CreateOrderDto } from './dto/create-order.dto';
import { envs, PRODUCT_SERVICE } from 'src/config';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { OrderPaginationDto } from './dto/order-pagination.dto';
import { ChangeOrderStatusDto } from './dto';
import { first, firstValueFrom } from 'rxjs';




@Injectable()
export class OrdersService extends PrismaClient implements OnModuleInit {

  constructor(
    @Inject(PRODUCT_SERVICE) private readonly productsClient: ClientProxy
  ) {
    const adapter = new PrismaPg({ connectionString: envs.databaseUrl });
    super({ adapter });
  }

  private readonly logger = new Logger('OrdersService');

  async onModuleInit() {
    await this.$connect();
    this.logger.log('OrdersService initialized and connected to the database');
  }

  async create(createOrderDto: CreateOrderDto) {

    try {

      // 1 confirmar los ids de los productos
      const productIds =  createOrderDto.items.map( item => item.productId );
      const products: any[] = await firstValueFrom(
        this.productsClient.send({ cmd: 'validate_products'}, productIds)
      )

      // 2 calcular de los valores
      const totalAmount = createOrderDto.items.reduce( (acc, orderItem) => {
        
        const price = products.find(p => p.id === orderItem.productId)?.price || 0;
        return price * orderItem.quantity;

      }, 0);

      const totalItems = createOrderDto.items.reduce( (acc, orderItem) => {
        return acc + orderItem.quantity;
      }, 0);

      // 3 crear la orden   
      const order = await this.order.create({
        data: {
          totalAmount: totalAmount,
          totalItems: totalItems,
          OrderItem: {
            createMany: {
              data: createOrderDto.items.map( (orderItem) => ({
                productId: orderItem.productId,
                quantity: orderItem.quantity,
                price: products.find(p => p.id === orderItem.productId)?.price || 0
              }))
            }
          }
        },
        include: {
          OrderItem: {
            select: {
              productId: true,
              quantity: true,
              price: true
            }
          }
        }
      });
      
      return {
        ...order,
        OrderItem: order.OrderItem.map( (orderItem) => ({
          ...orderItem,
          name: products.find(p => p.id === orderItem.productId)?.name || 'Unknown Product'
        }))
      }

    } catch (error) {
      throw new RpcException(
        {
          status: HttpStatus.BAD_REQUEST,
          message: `Error validating products: ${error.message}`
        }
      )
    }
    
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

    const items = await this.orderItem.findMany({
      where: { orderId: id },
      select: {
        productId: true,
        quantity: true,
        price: true
      }
    });

    const productIds = items.map(item => item.productId);

    const products: any[] = await firstValueFrom(
      this.productsClient.send({ cmd: 'validate_products' }, productIds)
    );

    return {
      ...order,
      items: items.map(item => ({
        ...item,
        name: products.find(p => p.id === item.productId)?.name || 'Unknown Product'
      }))
    };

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
