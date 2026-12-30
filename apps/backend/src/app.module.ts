import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { WebsiteThrottlerGuard } from './common/website-throttler.guard';
import { LandingMediaModule } from './landing-media/landing-media.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { RolesGuard } from './auth/guards/roles.guard';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { IdempotencyInterceptor } from './common/interceptors/idempotency.interceptor';
import { WebRefreshTokenInterceptor } from './common/interceptors/web-refresh-token.interceptor';
import { SalonsModule } from './salons/salons.module';
import { BookingsModule } from './bookings/bookings.module';
import { SalonAccessModule } from './common/salon-access/salon-access.module';
import { RealtimeModule } from './realtime/realtime.module';
import { QueueModule } from './queue/queue.module';
import { StyleAdvisorModule } from './style-advisor/style-advisor.module';
import { StyleLooksModule } from './style-advisor/style-looks.module';
import { PremiumModule } from './premium/premium.module';
import { PublicQueueModule } from './public-queue/public-queue.module';
import { SalonSetupModule } from './salon-setup/salon-setup.module';
import { AdminModule } from './admin/admin.module';
import { DashboardBookingsModule } from './dashboard-bookings/dashboard-bookings.module';
import { DashboardCustomersModule } from './dashboard-customers/dashboard-customers.module';
import { ShopPackagesModule } from './shop-packages/shop-packages.module';
import { MorningReportModule } from './morning-report/morning-report.module';
import { DashboardAnalyticsModule } from './dashboard-analytics/dashboard-analytics.module';
import { DashboardOverviewModule } from './dashboard-overview/dashboard-overview.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PushNotificationsModule } from './push-notifications/push-notifications.module';
import { RemindersModule } from './reminders/reminders.module';
import { ReviewsModule } from './reviews/reviews.module';
import { DashboardReviewsModule } from './dashboard-reviews/dashboard-reviews.module';
import { UserProfileModule } from './user-profile/user-profile.module';
import { VerificationModule } from './verification/verification.module';
import { CustomerCreditsModule } from './credits/customer-credits.module';
import { EmployeeModule } from './employee/employee.module';
import { DbDeadlineSchedulerModule } from './common/db-deadline-scheduler/db-deadline-scheduler.module';
import { SiteMetricsModule } from './site-metrics/site-metrics.module';
import { OwnerOpsModule } from './owner-ops/owner-ops.module';
import { AssistantModule } from './assistant/assistant.module';
import { SalonDescriptionModule } from './salon-description/salon-description.module';
import { InventoryModule } from './inventory/inventory.module';
import { FinanceModule } from './finance/finance.module';
import { CompanyDocumentsModule } from './company-documents/company-documents.module';
import { ProblemReportsModule } from './problem-reports/problem-reports.module';
import { LegalModule } from './legal/legal.module';
import { ShopModule } from './shop/shop.module';
import { CommerceModule } from './commerce/commerce.module';
import { GrowthModule } from './growth/growth.module';
import { LeadIntelModule } from './lead-intel/lead-intel.module';
import { SalonRequestsModule } from './salon-requests/salon-requests.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { CrmModule } from './crm/crm.module';
import { FieldTrackingModule } from './field-tracking/field-tracking.module';
import { VisitorIntelModule } from './visitor-intel/visitor-intel.module';
import { VideoStudioModule } from './video-studio/video-studio.module';
import { AiStudioModule } from './ai-studio/ai-studio.module';
import { WorkModule } from './work/work.module';
import { TalentModule } from './talent/talent.module';
import { HomeModule } from './home/home.module';
import { ConnectModule } from './connect/connect.module';
import { ConciergeModule } from './concierge/concierge.module';
import { SalesAgentModule } from './sales-agent/sales-agent.module';
import { MarketingAgentModule } from './marketing-agent/marketing-agent.module';
import { AiPlatformModule } from './ai-platform/ai-platform.module';
import { PayModule } from './pay/pay.module';
import { TipsModule } from './tips/tips.module';
import { ProfessionalCommitmentsModule } from './common/professional-commitments/professional-commitments.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DbDeadlineSchedulerModule,
    SiteMetricsModule,
    LandingMediaModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 60 }]),
    PrismaModule,
    ProfessionalCommitmentsModule,
    SalonAccessModule,
    HealthModule,
    AuthModule,
    EmployeeModule,
    // BookingsModule and QueueModule are registered before SalonsModule so their
    // `salons/:salonId/...` sub-routes (BookingInfoController's `booking/{staff,availability,
    // cancellation-policy}`, SalonQueueController's `queue/{status,join}`) are matched by
    // Nest/Express before SalonsController's `salons/:countryCode/:citySlug/:salonSlug` route —
    // all of these are exactly 3 path-segments after `salons/`, and Express's router matches by
    // registration order, not specificity, so the fully-wildcard discovery route previously
    // intercepted every request shaped like one of these sub-routes (see BookingInfoController's
    // own doc comment, whose old "structurally non-overlapping" claim assumed order-independent
    // matching, which Express does not do). Any future `salons/:salonId/<literal>/...` controller
    // needs to be registered here too, before SalonsModule, or it will hit the same bug.
    CustomerCreditsModule,
    BookingsModule,
    QueueModule,
    // Owner-operations routes (dashboard/..., invoices/mine) — registered before SalonsModule like
    // the other salon-scoped controllers above.
    OwnerOpsModule,
    // Action Assistant (issue #362): own assistant/* routes; reuses the modules above.
    AssistantModule,
    SalonDescriptionModule,
    InventoryModule,
    FinanceModule,
    CompanyDocumentsModule,
    ProblemReportsModule,
    LegalModule,
    ShopModule,
    // FastQue Direct Commerce (off unless FASTQUE_DIRECT_COMMERCE_ENABLED=true).
    CommerceModule,
    GrowthModule,
    LeadIntelModule,
    SalonRequestsModule,
    SalonsModule,
    RealtimeModule,
    PremiumModule,
    StyleAdvisorModule,
    StyleLooksModule,
    PublicQueueModule,
    SalonSetupModule,
    // Before AdminModule so admin/onboarding/* never meets a broader admin route first.
    OnboardingModule,
    CrmModule,
    // Field sales tracking (field-tracking/* routes; off unless FIELD_TRACKING_ENABLED=true).
    FieldTrackingModule,
    VisitorIntelModule,
    VideoStudioModule,
    AiStudioModule,
    AdminModule,
    DashboardBookingsModule,
    DashboardCustomersModule,
    ShopPackagesModule,
    MorningReportModule,
    DashboardAnalyticsModule,
    DashboardOverviewModule,
    NotificationsModule,
    PushNotificationsModule,
    RemindersModule,
    ReviewsModule,
    DashboardReviewsModule,
    UserProfileModule,
    VerificationModule,
    // FastQue Work marketplace (work/* routes; off unless WORK_MARKETPLACE_ENABLED=true).
    WorkModule,
    // FastQue Talent (talent/* routes; off unless FASTQUE_TALENT_ENABLED=true).
    TalentModule,
    // FastQue Home (home/*, admin/home/*, dashboard/salons/:id/home/*; off unless FASTQUE_HOME_ENABLED=true).
    HomeModule,
    ConnectModule,
    // FastQue AI Concierge (concierge/* routes; off unless CONCIERGE_ENABLED=true).
    ConciergeModule,
    SalesAgentModule,
    MarketingAgentModule,
    AiPlatformModule,
    // FastQue Pay: central payments (Razorpay test mode only), off unless PAY_ENABLED=true.
    PayModule,
    // FastQue Digital Tips, off unless TIPS_ENABLED=true (docs/tips/).
    TipsModule,
    // Feature modules (staff/chair roster CRUD, payments, admin) are added in later phases per
    // PROJECT_STRUCTURE.md.
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: WebsiteThrottlerGuard },
    // Default-deny: every route requires a valid access token unless marked @Public().
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Runs after JwtAuthGuard; enforces @Roles() where present.
    { provide: APP_GUARD, useClass: RolesGuard },
    // No-ops on any route not marked @Idempotent() — see IdempotencyInterceptor's own docs.
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    // Browsers get the refresh token only as the httpOnly cookie, never in the JSON body (H1).
    { provide: APP_INTERCEPTOR, useClass: WebRefreshTokenInterceptor },
  ],
})
export class AppModule {}
